import { Suspense } from "react";
import { usePageTitle } from "../hooks/usePageTitle.ts";
import { ErrorBoundary } from "../components/ErrorBoundary.tsx";
import ThemeToggle from "../components/ThemeToggle.tsx";
import { Button, Card, Spinner, Toasts, cx } from "../components/ui.tsx";
import { PeoplePage } from "../features/admin/PeoplePage.tsx";
import BalancerPage from "../features/balancer/BalancerPage.tsx";
import HomePage from "../features/home/HomePage.tsx";
import { ProfilePage } from "../features/account/ProfilePage.tsx";
import { SignInPage, SignUpPage } from "../features/account/AuthPages.tsx";
import { SportPage, SportsPage } from "../features/sports/SportsPages.tsx";
import { CustomSportPage } from "../features/sports/CustomSportPage.tsx";
import { TournamentsPage } from "../features/tournaments/TournamentsPage.tsx";
import { CreateTournamentPage } from "../features/tournaments/CreateTournamentPage.tsx";
import { TournamentPage } from "../features/tournaments/TournamentPage.tsx";
import { href, navigate, useRoute } from "../state/route.ts";
import { bootSession, session, useBootError, useMode, useReady, useUser } from "../state/session.ts";
import { dismiss, useToasts } from "../state/toast.ts";
import { Logo } from "./Logo.tsx";

const NAV = [
  { to: "/tournaments", label: "Tournaments", match: ["tournaments", "t"] },
  { to: "/sports", label: "Sports", match: ["sports"] },
  { to: "/balancer", label: "Team Balancer", match: ["balancer"] },
];

function Header() {
  const user = useUser();
  const route = useRoute();
  const first = route.segments[0];
  return (
    <header className="sticky top-0 z-40 bg-white/80 backdrop-blur border-b border-gray-100">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center gap-4 flex-wrap">
        <a href={href("/")} className="flex items-center gap-2 text-slate-800 hover:text-slate-800" aria-label="Matchday home">
          <Logo className="h-8 w-8" />
          <span className="text-xl font-extrabold tracking-tight">Matchday</span>
        </a>
        <nav className="flex gap-1 order-3 sm:order-none w-full sm:w-auto overflow-x-auto" aria-label="Main">
          {[...NAV, ...(user?.role === "superadmin" ? [{ to: "/people", label: "People", match: ["people"] }] : [])].map((n) => (
            <a
              key={n.to}
              href={href(n.to)}
              className={cx("px-3 py-1.5 rounded-lg text-sm whitespace-nowrap", n.match.includes(first) ? "bg-emerald-100 text-emerald-800" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900")}
            >
              {n.label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          {user ? (
            <>
              <a href={href("/profile")} className="flex items-center gap-2 rounded-full pl-1 pr-3 py-1 hover:bg-gray-100 text-slate-700">
                <span className="h-7 w-7 rounded-full bg-indigo-600 text-white grid place-items-center text-sm font-semibold">{user.name.slice(0, 1).toUpperCase()}</span>
                <span className="text-sm hidden sm:inline">@{user.username}</span>
                {user.role !== "user" && (
                  <span data-testid="role-badge" className="rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold px-2 py-0.5">
                    {user.role === "superadmin" ? "Super admin" : "Admin"}
                  </span>
                )}
              </a>
              <button type="button"
                onClick={() => void session.signOut().then(() => navigate("/"))}
                className="text-sm text-gray-500 hover:text-gray-800 px-2 py-1 rounded-lg hover:bg-gray-100"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <a href={href("/signin")} className="text-sm px-3 py-1.5 rounded-lg text-gray-700 hover:bg-gray-100">
                Sign in
              </a>
              <a href={href("/signup")} className="text-sm px-4 py-1.5 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 hover:text-white shadow-sm">
                Sign up
              </a>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

const TITLES: Record<string, string> = {
  signup: "Join",
  signin: "Sign in",
  profile: "Your profile",
  sports: "Sports",
  tournaments: "Tournaments",
  balancer: "Team Balancer",
  people: "People",
};

function Routes() {
  const { segments } = useRoute();
  const [a, b, c] = segments;
  usePageTitle(a === undefined ? null : a === "t" && b && b !== "new" ? undefined : a === "t" ? "New tournament" : (TITLES[a] ?? "Page not found"));
  switch (a) {
    case undefined:
      return <HomePage />;
    case "signup":
      return <SignUpPage />;
    case "signin":
      return <SignInPage />;
    case "profile":
      return <ProfilePage />;
    case "sports":
      if (b === "new") return <CustomSportPage />;
      return b ? <SportPage id={b} /> : <SportsPage />;
    case "tournaments":
      return <TournamentsPage />;
    case "t":
      if (b === "new") return <CreateTournamentPage />;
      return b ? <TournamentPage id={b} tab={c} /> : <TournamentsPage />;
    case "balancer":
      return <BalancerPage />;
    case "people":
      return <PeoplePage />;
    default:
      return (
        <div className="text-center py-20">
          <div className="text-5xl mb-3">🧭</div>
          <p className="font-semibold">That page doesn't exist.</p>
          <a href={href("/")}>Back to Matchday</a>
        </div>
      );
  }
}

export default function App() {
  const ready = useReady();
  const bootError = useBootError();
  const mode = useMode();
  const toasts = useToasts();
  const route = useRoute();
  // Reset the error boundary when you move to another page or tournament, but not between a
  // tournament's tabs (/t/abc → /t/abc/standings): remounting there reloaded the whole page.
  const pageKey = route.segments.slice(0, 2).join("/");
  return (
    <div className="min-h-screen page-bg flex flex-col">
      <Header />
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6">
        {ready ? (
          <ErrorBoundary key={pageKey}>
            <Suspense fallback={<Spinner />}>
              <Routes />
            </Suspense>
          </ErrorBoundary>
        ) : bootError ? (
          <Card className="max-w-md mx-auto text-center" data-testid="boot-error">
            <h1 className="text-xl font-bold mb-2">We can't reach Matchday right now</h1>
            <p className="text-sm text-gray-600 mb-4">{bootError} Your data is safe; this is usually a short hiccup. If it keeps happening, check that you're using the main address rather than a protected preview link.</p>
            <Button onClick={() => void bootSession()}>Try again</Button>
          </Card>
        ) : (
          <Spinner label="Warming up the scoreboard…" />
        )}
      </main>
      <footer className="text-center text-xs text-gray-500 py-6 px-4">
        {mode === "local" && (
          <p className="mb-1 inline-block rounded-full bg-amber-100 text-amber-800 px-3 py-1" data-testid="local-mode">
            Demo mode: no server found, so everything is saved in this browser only.
          </p>
        )}
        <p>Matchday · Leagues, knockouts and Swiss for every game you play.</p>
      </footer>
      <Toasts items={toasts} onDismiss={dismiss} />
    </div>
  );
}
