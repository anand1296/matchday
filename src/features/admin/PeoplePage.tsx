import { useEffect, useState } from "react";
import { Badge, Button, Card, EmptyState, Spinner } from "../../components/ui.tsx";
import { formatDate } from "../../lib/format.ts";
import type { PersonSummary, Role } from "../../platform/types.ts";
import { href } from "../../state/route.ts";
import { getApi, useUser } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";

const ROLE_LABEL: Record<Role, string> = { superadmin: "Site admin", admin: "Admin", user: "Player" };

/** Superadmin only: decide who may create tournaments. */
export function PeoplePage() {
  const user = useUser();
  const [people, setPeople] = useState<PersonSummary[] | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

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
      <EmptyState emoji="🔒" title="Only the site admin can see this">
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
      <input aria-label="Search people" placeholder="Search by name or username" value={query} onChange={(e) => setQuery(e.target.value)} />
      <Card className="p-0! overflow-hidden">
        <ul className="divide-y divide-gray-100" data-testid="people">
          {shown.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="font-medium text-slate-800 truncate">{p.name}</p>
                <p className="text-xs text-gray-500">@{p.username} · joined {formatDate(p.createdAt)}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={p.role === "user" ? "gray" : "green"}>{ROLE_LABEL[p.role]}</Badge>
                {p.role === "user" && (
                  <Button size="sm" disabled={busy === p.id} onClick={() => void change(p, "admin")} aria-label={`Make ${p.name} an admin`}>
                    Make admin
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
    </div>
  );
}
