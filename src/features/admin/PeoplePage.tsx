import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Badge, Button, Card, EmptyState, Field, Modal, Spinner } from "../../components/ui.tsx";
import { formatDate } from "../../lib/format.ts";
import type { PersonSummary, Role } from "../../platform/types.ts";
import { USERNAME_RE, dobProblem, normaliseUsername, passwordProblem } from "../../platform/validate.ts";
import { href } from "../../state/route.ts";
import { getApi, session, useUser } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";

const ROLE_LABEL: Record<Role, string> = { superadmin: "Super admin", admin: "Admin", user: "Player" };

type Action = { kind: "password" | "username" | "delete"; person: PersonSummary };

function AddPersonCard({ onAdded }: { onAdded: (p: PersonSummary) => void }) {
  const { register, handleSubmit, reset, getValues, setError, formState: { errors, isSubmitting } } = useForm<{ name: string; username: string; dob: string; password: string }>();
  return (
    <Card>
      <h2 className="text-lg font-semibold mb-3">Add a person</h2>
      <form
        noValidate
        className="grid sm:grid-cols-2 gap-x-4"
        onSubmit={handleSubmit(async (values) => {
          try {
            const created = await getApi().createPerson({ ...values, username: normaliseUsername(values.username) });
            onAdded(created);
            reset();
            toast("success", `Added @${created.username}. Share the password with them.`);
          } catch (error) {
            if (error instanceof Error && "code" in error && (error as { code: string }).code === "conflict") setError("username", { message: error.message });
            else toastError(error);
          }
        })}
      >
        <Field label="Name" htmlFor="np-name" error={errors.name?.message}>
          <input id="np-name" {...register("name", { required: "Enter a name" })} />
        </Field>
        <Field label="Username" htmlFor="np-username" error={errors.username?.message}>
          <input id="np-username" autoCapitalize="none" {...register("username", { validate: (v) => USERNAME_RE.test(normaliseUsername(v)) || "3-24 letters, numbers, dots, dashes or underscores" })} />
        </Field>
        <Field label="Date of birth" htmlFor="np-dob" error={errors.dob?.message}>
          <input id="np-dob" type="date" {...register("dob", { validate: (v) => dobProblem(v) ?? true })} />
        </Field>
        <Field label="Temporary password" htmlFor="np-password" hint="They can change it from their profile." error={errors.password?.message}>
          <input id="np-password" type="text" autoComplete="off" {...register("password", { validate: (v) => passwordProblem(v, getValues("username")) ?? true })} />
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={isSubmitting}>
            Add person
          </Button>
        </div>
      </form>
    </Card>
  );
}

function ActionDialog({ action, onClose, onDone }: { action: Action | null; onClose: () => void; onDone: (a: Action, updated?: PersonSummary) => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!action) return null;
  const { kind, person } = action;
  const run = async () => {
    setBusy(true);
    setError("");
    try {
      if (kind === "password") {
        await getApi().resetPassword(person.id, value);
        toast("success", `New password set for @${person.username}. Share it with them.`);
        onDone(action);
      } else if (kind === "username") {
        const updated = await getApi().renamePerson(person.id, value);
        toast("success", `@${person.username} is now @${updated.username}`);
        onDone(action, updated);
      } else {
        await getApi().deletePerson(person.id);
        toast("success", `Deleted @${person.username}`);
        onDone(action);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };
  const title = kind === "password" ? `Reset password for ${person.name}` : kind === "username" ? `Change username for ${person.name}` : `Delete ${person.name}?`;
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={kind === "delete" ? "danger" : "primary"} disabled={busy || (kind !== "delete" && !value)} onClick={() => void run()}>
            {kind === "password" ? "Set password" : kind === "username" ? "Change username" : "Delete account"}
          </Button>
        </>
      }
    >
      {kind === "delete" ? (
        <p className="text-sm text-gray-700">
          This removes @{person.username} and any tournaments they created. In other tournaments they stay listed by name only. It can't be undone.
        </p>
      ) : (
        <Field
          label={kind === "password" ? "New password" : "New username"}
          htmlFor="action-value"
          hint={kind === "password" ? "At least 8 characters. They're signed out everywhere else." : "3-24 letters, numbers, dots, dashes or underscores."}
        >
          <input id="action-value" type="text" autoComplete="off" autoCapitalize="none" value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600 mt-2">
          {error}
        </p>
      )}
    </Modal>
  );
}

/** Superadmin only: decide who may create tournaments, and manage people's accounts. */
export function PeoplePage() {
  const user = useUser();
  const [people, setPeople] = useState<PersonSummary[] | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);

  useEffect(() => {
    if (user?.role !== "superadmin") return;
    let live = true;
    getApi().listPeople().then((list) => live && setPeople(list)).catch(toastError);
    return () => {
      live = false;
    };
  }, [user?.role]);

  if (user?.role !== "superadmin") {
    return (
      <EmptyState emoji="🔒" title="Only the super admin can see this">
        <a href={href("/")}>Back to Matchday</a>
      </EmptyState>
    );
  }
  if (!people) return <Spinner label="Loading people…" />;

  const change = async (person: PersonSummary, role: "user" | "admin") => {
    setBusy(person.id);
    try {
      const updated = await getApi().setRole(person.id, role);
      setPeople((list) => list?.map((p) => (p.id === updated.id ? updated : p)) ?? null);
      toast("success", role === "admin" ? `@${person.username} can now create tournaments` : `@${person.username} is back to a regular player`);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(null);
    }
  };

  const q = query.trim().toLowerCase().replace(/^@/, "");
  const shown = people.filter((p) => !q || p.username.includes(q) || p.name.toLowerCase().includes(q));
  return (
    <div className="max-w-3xl mx-auto grid gap-5">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-800">People</h1>
        <p className="text-gray-600">Admins can create tournaments. Everyone else can join and follow them.</p>
      </div>
      <AddPersonCard onAdded={(p) => setPeople((list) => [...(list ?? []), p])} />
      <input aria-label="Search people" placeholder="Search by name or username" value={query} onChange={(e) => setQuery(e.target.value)} />
      <Card className="p-0! overflow-hidden">
        <ul className="divide-y divide-gray-100" data-testid="people">
          {shown.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="font-medium text-slate-800 truncate">{p.name}</p>
                <p className="text-xs text-gray-500">@{p.username} · joined {formatDate(p.createdAt)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={p.role === "user" ? "gray" : "green"}>{ROLE_LABEL[p.role]}</Badge>
                {p.role === "user" && (
                  <Button size="sm" disabled={busy === p.id} onClick={() => void change(p, "admin")} aria-label={`Make ${p.name} an admin`}>
                    Make admin
                  </Button>
                )}
                <Button size="sm" variant="secondary" onClick={() => setAction({ kind: "password", person: p })} aria-label={`Reset password for ${p.name}`}>
                  Reset password
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setAction({ kind: "username", person: p })} aria-label={`Change username for ${p.name}`}>
                  Rename
                </Button>
                {p.role !== "superadmin" && (
                  <Button size="sm" variant="danger" onClick={() => setAction({ kind: "delete", person: p })} aria-label={`Delete ${p.name}`}>
                    Delete
                  </Button>
                )}
                {p.role === "admin" && (
                  <Button size="sm" variant="secondary" disabled={busy === p.id} onClick={() => void change(p, "user")} aria-label={`Remove admin from ${p.name}`}>
                    Remove admin
                  </Button>
                )}
              </div>
            </li>
          ))}
          {shown.length === 0 && <li className="px-4 py-6 text-center text-sm text-gray-500">No one matches.</li>}
        </ul>
      </Card>
      <ActionDialog
        key={action ? `${action.kind}:${action.person.id}` : "none"}
        action={action}
        onClose={() => setAction(null)}
        onDone={(a, updated) => {
          setPeople((list) =>
            a.kind === "delete" ? (list?.filter((p) => p.id !== a.person.id) ?? null) : updated ? (list?.map((p) => (p.id === updated.id ? updated : p)) ?? null) : list,
          );
          if (updated && updated.id === user.id) void session.refresh();
          setAction(null);
        }}
      />
    </div>
  );
}
