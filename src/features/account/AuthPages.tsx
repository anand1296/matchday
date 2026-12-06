import { useState } from "react";
import { useForm } from "react-hook-form";
import { Button, Card, Field, PasswordInput, Stepper } from "../../components/ui.tsx";
import { ratingProblem, type SportRating } from "../../lib/ratings.ts";
import { ApiError } from "../../platform/types.ts";
import { USERNAME_RE, dobProblem, normaliseUsername, passwordProblem } from "../../platform/validate.ts";
import { href, navigate, useRoute } from "../../state/route.ts";
import { session, useSports, useUser } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";
import { SportRatingEditor } from "./SportRatingEditor.tsx";

interface IdentityForm {
  name: string;
  username: string;
  password: string;
  dob: string;
  email: string;
  phone: string;
}

function useNext(): string {
  const { query } = useRoute();
  const next = query.get("next") ?? "";
  return /^\/[A-Za-z0-9/_-]*$/.test(next) ? next : "/";
}

export function SignUpPage() {
  const next = useNext();
  const user = useUser();
  const sports = useSports();
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<SportRating[]>([]);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const form = useForm<IdentityForm>({ mode: "onTouched", defaultValues: { name: "", username: "", password: "", dob: "", email: "", phone: "" } });
  const { register, handleSubmit, formState, getValues } = form;
  const { errors } = formState;

  if (user) {
    return (
      <Card className="max-w-md mx-auto text-center">
        <p className="mb-3">You're signed in as <strong>@{user.username}</strong>.</p>
        <a href={href("/profile")}>Go to your profile</a>
      </Card>
    );
  }

  const create = async (identity: IdentityForm) => {
    for (const entry of picked) {
      const sport = sports.find((s) => s.id === entry.sportId)!;
      const problem = ratingProblem(sport, entry);
      if (problem) {
        setFormError(`${sport.name}: ${problem}`);
        return;
      }
    }
    setBusy(true);
    setFormError("");
    try {
      await session.signUp({ ...identity, username: normaliseUsername(identity.username), sports: picked });
      toast("success", `Welcome to Matchday, ${identity.name.split(" ")[0]}!`);
      navigate(next);
    } catch (error) {
      if (error instanceof ApiError && error.code === "conflict") {
        setStep(0);
        form.setError("username", { message: error.message });
      } else {
        setFormError(error instanceof Error ? error.message : "Couldn't create your account.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-3xl font-extrabold text-slate-800 mb-1">Join Matchday</h1>
      <p className="text-gray-600 mb-5">A few details and you're in. No spam, no tracking.</p>
      <Stepper steps={["About you", "Your games"]} current={step} />

      <form
        noValidate
        onSubmit={(event) => {
          // Pressing Enter on the first step goes to the next step; only the last step creates the account.
          if (step === 0) {
            event.preventDefault();
            void form.trigger(["name", "username", "password", "dob", "email", "phone"]).then((ok) => ok && setStep(1));
            return;
          }
          void handleSubmit(create)(event);
        }}
      >
        <Card className={step === 0 ? "" : "hidden"}>
          <Field label="Name" htmlFor="name" error={errors.name?.message}>
            <input id="name" autoComplete="name" {...register("name", { required: "Tell us what to call you", maxLength: { value: 60, message: "Up to 60 characters" } })} />
          </Field>
          <Field label="Username" htmlFor="username" hint="3-24 letters, numbers, dots, dashes or underscores. You'll sign in with it." error={errors.username?.message}>
            <input
              id="username"
              autoComplete="username"
              autoCapitalize="none"
              {...register("username", { required: "Pick a username", validate: (v) => USERNAME_RE.test(normaliseUsername(v)) || "3-24 letters, numbers, dots, dashes or underscores" })}
            />
          </Field>
          <Field label="Password" htmlFor="password" hint="At least 8 characters. A few random words is a good one." error={errors.password?.message}>
            <PasswordInput
              id="password"
              autoComplete="new-password"
              {...register("password", { validate: (v) => passwordProblem(v, getValues("username")) ?? true })}
            />
          </Field>
          <Field label="Date of birth" htmlFor="dob" hint="Used to tell people apart in tournaments. It isn't how you sign in." error={errors.dob?.message}>
            <input id="dob" type="date" autoComplete="bday" max={new Date().toISOString().slice(0, 10)} {...register("dob", { validate: (v) => dobProblem(v) ?? true })} />
          </Field>
          <details className="mb-4 rounded-xl bg-gray-50 p-3">
            <summary className="cursor-pointer text-sm font-medium text-slate-700">Add an email or phone number (optional)</summary>
            <p className="text-xs text-gray-500 my-2">Totally up to you. We don't use them for anything except showing them to the organisers of tournaments you join, if you add them.</p>
            <Field label="Email" htmlFor="email" error={errors.email?.message}>
              <input id="email" type="email" autoComplete="email" {...register("email", { pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: "That email doesn't look right" } })} />
            </Field>
            <Field label="Phone" htmlFor="phone" error={errors.phone?.message}>
              <input id="phone" type="tel" autoComplete="tel" {...register("phone", { pattern: { value: /^[+()\d\s.-]{6,20}$/, message: "That number doesn't look right" } })} />
            </Field>
          </details>
          <div className="flex justify-end">
            <Button
              onClick={async () => {
                if (await form.trigger(["name", "username", "password", "dob", "email", "phone"])) setStep(1);
              }}
            >
              Next: your games →
            </Button>
          </div>
        </Card>

        <Card className={step === 1 ? "" : "hidden"}>
          <h2 className="text-lg font-semibold mb-1">Which games do you play?</h2>
          <p className="text-sm text-gray-600 mb-4">Optional. Tick the ones you play and rate yourself from 1 to 10. Cricketers also pick a specialization and rate batting and bowling.</p>
          <SportRatingEditor value={picked} onChange={setPicked} />
          {formError && (
            <p role="alert" className="text-sm text-red-600 mt-4">
              {formError}
            </p>
          )}
          <div className="flex justify-between mt-6">
            <Button variant="secondary" onClick={() => setStep(0)}>
              ← Back
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Creating…" : "Create my account"}
            </Button>
          </div>
        </Card>
      </form>
      <p className="text-sm text-gray-600 text-center mt-5">
        Already have an account? <a href={href("/signin")}>Sign in</a>
      </p>
    </div>
  );
}

interface SignInForm {
  username: string;
  password: string;
  dob: string;
}

export function SignInPage() {
  const next = useNext();
  const user = useUser();
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, formState: { errors } } = useForm<SignInForm>({ defaultValues: { username: "", password: "", dob: "" } });
  const [legacy, setLegacy] = useState(false);
  if (user) {
    return (
      <Card className="max-w-md mx-auto text-center">
        <p>You're signed in as <strong>@{user.username}</strong>.</p>
      </Card>
    );
  }
  const submit = async (values: SignInForm) => {
    setBusy(true);
    try {
      const signedIn = await session.signIn(values.username, values.password, legacy ? values.dob : undefined);
      toast("success", `Welcome back, ${signedIn.name.split(" ")[0]}!`);
      navigate(next);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="max-w-md mx-auto">
      <h1 className="text-3xl font-extrabold text-slate-800 mb-1">Welcome back</h1>
      <p className="text-gray-600 mb-2">Sign in with your username and password.</p>
      <p className="text-sm text-gray-700 bg-indigo-50 rounded-xl px-4 py-3 mb-5" data-testid="pitch">
        🏆 <strong>Matchday</strong> turns "we should play sometime" into fixtures, brackets and bragging rights. Cricket, chess, table tennis, carrom or a game you just invented: we draw the schedule, keep the score and settle who buys the chai.
      </p>
      <Card>
        <form onSubmit={handleSubmit(submit)} noValidate>
          <Field label="Username" htmlFor="si-username" error={errors.username?.message}>
            <input id="si-username" autoComplete="username" autoCapitalize="none" autoFocus {...register("username", { required: "Enter your username" })} />
          </Field>
          <Field label={legacy ? "Choose a password" : "Password"} htmlFor="si-password" hint={legacy ? "At least 8 characters. You'll use it from now on." : undefined} error={errors.password?.message}>
            <PasswordInput
              id="si-password"
              autoComplete={legacy ? "new-password" : "current-password"}
              {...register("password", { required: "Enter your password" })}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm text-gray-700 mb-4">
            <input type="checkbox" checked={legacy} onChange={(e) => setLegacy(e.target.checked)} />
            I don't have a password yet (I joined before passwords)
          </label>
          {legacy && (
            <Field label="Date of birth" htmlFor="si-dob" hint="Just this once, to show it's you." error={errors.dob?.message}>
              <input id="si-dob" type="date" {...register("dob", { required: "Enter your date of birth" })} />
            </Field>
          )}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </Card>
      <p className="text-sm text-gray-500 text-center mt-4">Forgot your password? Ask the super admin to reset it for you.</p>
      <p className="text-sm text-gray-600 text-center mt-2">
        New here? <a href={href("/signup")}>Create an account</a>
      </p>
    </div>
  );
}
