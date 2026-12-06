import { useState } from "react";
import { useForm } from "react-hook-form";
import { Button, Card, Field, Modal, SectionTitle } from "../../components/ui.tsx";
import { formatDate } from "../../lib/format.ts";
import { type SportRating } from "../../lib/ratings.ts";
import { href, navigate } from "../../state/route.ts";
import { passwordProblem } from "../../platform/validate.ts";
import { getApi, session, useSports, useUser } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";
import { SportRatingEditor } from "./SportRatingEditor.tsx";

interface ContactForm {
  name: string;
  email: string;
  phone: string;
}

function ChangePasswordCard({ username }: { username: string }) {
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<{ current: string; next: string }>();
  return (
    <Card>
      <SectionTitle>Password</SectionTitle>
      <form
        noValidate
        onSubmit={handleSubmit(async ({ current, next }) => {
          try {
            await getApi().changePassword(current, next);
            reset();
            toast("success", "Password changed");
          } catch (error) {
            toastError(error);
          }
        })}
      >
        <Field label="Current password" htmlFor="pw-current" error={errors.current?.message}>
          <input id="pw-current" type="password" autoComplete="current-password" {...register("current", { required: "Enter your current password" })} />
        </Field>
        <Field label="New password" htmlFor="pw-new" hint="At least 8 characters." error={errors.next?.message}>
          <input id="pw-new" type="password" autoComplete="new-password" {...register("next", { validate: (v) => passwordProblem(v, username) ?? true })} />
        </Field>
        <Button type="submit" disabled={isSubmitting}>
          Change password
        </Button>
      </form>
    </Card>
  );
}

export function ProfilePage() {
  const user = useUser();
  const sports = useSports();
  const [mine, setMine] = useState<SportRating[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { register, handleSubmit, formState: { errors, isDirty } } = useForm<ContactForm>({
    values: { name: user?.name ?? "", email: user?.email ?? "", phone: user?.phone ?? "" },
  });

  if (!user) {
    return (
      <Card className="max-w-md mx-auto text-center">
        <div className="text-4xl mb-2">🔐</div>
        <p className="mb-3">Sign in to see your profile.</p>
        <a href={href("/signin?next=/profile")}>Sign in</a>
      </Card>
    );
  }
  const ratings = mine ?? user.sports;
  const dirty = JSON.stringify(ratings) !== JSON.stringify(user.sports);

  return (
    <div className="max-w-3xl mx-auto grid gap-5">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-800">{user.name}</h1>
        <p className="text-gray-600">
          @{user.username}{user.role !== "user" && ` · ${user.role === "superadmin" ? "site admin" : "admin"}`} · born {formatDate(user.dob)} · joined {formatDate(user.createdAt)}
        </p>
      </div>

      <Card>
        <SectionTitle>Contact (optional)</SectionTitle>
        <form
          onSubmit={handleSubmit(async (v) => {
            try {
              await session.updateProfile({ name: v.name, email: v.email || null, phone: v.phone || null });
              toast("success", "Profile saved");
            } catch (error) {
              toastError(error);
            }
          })}
          noValidate
        >
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Name" htmlFor="p-name" error={errors.name?.message}>
              <input id="p-name" {...register("name", { required: "Name can't be empty" })} />
            </Field>
            <Field label="Email" htmlFor="p-email">
              <input id="p-email" type="email" {...register("email")} />
            </Field>
            <Field label="Phone" htmlFor="p-phone">
              <input id="p-phone" type="tel" {...register("phone")} />
            </Field>
          </div>
          <Button type="submit" disabled={!isDirty}>
            Save details
          </Button>
        </form>
      </Card>

      <Card>
        <SectionTitle
          aside={
            <Button disabled={!dirty} onClick={() => void session.saveSports(ratings).then(() => { setMine(null); toast("success", "Ratings saved"); }).catch(toastError)}>
              Save ratings
            </Button>
          }
        >
          My games and ratings
        </SectionTitle>
        <SportRatingEditor value={ratings} onChange={setMine} />
        <p className="text-sm text-gray-500 mt-3">
          Don't see your game? <a href={href("/sports/new")}>Create a custom game</a>. {sports.length} games available.
        </p>
      </Card>

      <ChangePasswordCard username={user.username} />

      <Card className="border-red-100">
        <SectionTitle>Delete account</SectionTitle>
        <p className="text-sm text-gray-600 mb-3">Removes your profile and any tournaments you created. In other tournaments you stay listed by name only.</p>
        <Button variant="danger" onClick={() => setConfirmDelete(true)}>
          Delete my account
        </Button>
      </Card>

      <Modal
        open={confirmDelete}
        title="Delete your account?"
        onClose={() => setConfirmDelete(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              onClick={() =>
                void session
                  .deleteAccount()
                  .then(() => {
                    setConfirmDelete(false);
                    navigate("/");
                    toast("info", "Your account was deleted.");
                  })
                  .catch(toastError)
              }
            >
              Yes, delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-gray-600">This can't be undone.</p>
      </Modal>
    </div>
  );
}
