import { Suspense, useCallback, useMemo, useRef } from "react";
import { Badge, Button, EmptyState, Spinner, Tabs } from "../../components/ui.tsx";
import { computeProgress } from "../../engine/lifecycle.ts";
import type { Match } from "../../engine/types.ts";
import { ErrorBoundary } from "../../components/ErrorBoundary.tsx";
import type { TournamentView } from "../../platform/types.ts";
import { usePageTitle } from "../../hooks/usePageTitle.ts";
import { navigate } from "../../state/route.ts";
import { forget, invalidate, prime, useResource } from "../../state/resource.ts";
import { getApi, useSport, useUser } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";
import { formatDate } from "../../lib/format.ts";
import { formatSchedule, scheduleStatus } from "../../lib/schedule.ts";
import { TournamentProvider, type TournamentCtx } from "./context.tsx";
import { FixturesTab } from "./FixturesTab.tsx";
import { ManageTab } from "./ManageTab.tsx";
import { OverviewTab } from "./OverviewTab.tsx";
import { PlayersTab } from "./PlayersTab.tsx";
import { RulesTab } from "./RulesTab.tsx";
import { StandingsTab } from "./StandingsTab.tsx";
import { AddToCalendarButton, ShareInviteButton } from "./TournamentActions.tsx";

type TabId = "overview" | "players" | "fixtures" | "standings" | "rules" | "manage";
const TAB_IDS: TabId[] = ["overview", "players", "fixtures", "standings", "rules", "manage"];

export function TournamentPage({ id, tab }: { id: string; tab?: string }) {
  // Opening a tournament always shows fresh data (others may have joined or scored since).
  const loadedFor = useRef<string | null>(null);
  if (loadedFor.current !== id) {
    loadedFor.current = id;
    forget(`t:${id}:`);
  }
  return (
    <ErrorBoundary>
      <Suspense fallback={<Spinner label="Loading tournament…" />}>
        <Loaded id={id} tab={tab} />
      </Suspense>
    </ErrorBoundary>
  );
}

function Loaded({ id, tab }: { id: string; tab?: string }) {
  const user = useUser();
  const key = `t:${id}:${user?.id ?? "anon"}`;
  const t = useResource(key, () => getApi().getTournament(id));
  const sport = useSport(t.sportId);
  usePageTitle(t.name);

  const setView = useCallback(
    (view: TournamentView) => {
      prime(key, view);
      invalidate("tournaments");
    },
    [key],
  );

  const ctx = useMemo<TournamentCtx | null>(() => {
    if (!sport) return null;
    const entries = new Map(t.entries.map((e) => [e.id, e]));
    const players = new Map(t.players.map((p) => [p.id, p]));
    const registrationOpen = t.status === "registration" && Date.now() < new Date(t.registrationDeadline).getTime();
    const saveMatches = async (next: Match[]) => {
      const before = new Map(t.matches.map((m) => [m.id, JSON.stringify(m)]));
      const nextIds = new Set(next.map((m) => m.id));
      const upsert = next.filter((m) => before.get(m.id) !== JSON.stringify(m));
      const remove = t.matches.filter((m) => !nextIds.has(m.id)).map((m) => m.id);
      const done = computeProgress(t.config, t.entries, next).phase === "completed";
      try {
        setView(await getApi().saveMatches(t.id, { upsert, remove, status: done ? "completed" : "live", baseRevision: t.revision }));
        return true;
      } catch (error) {
        toastError(error);
        // Revision conflict: show whatever is current now.
        void getApi().getTournament(t.id).then(setView).catch(() => undefined);
        return false;
      }
    };
    return {
      t,
      sport,
      entries,
      players,
      registrationOpen,
      entryName: (eid, fallback = "TBD") => (eid ? (entries.get(eid)?.name ?? fallback) : fallback),
      playerName: (pid) => players.get(pid)?.name ?? "Unknown",
      setView,
      saveMatches,
      finish: async () => {
        setView(await getApi().saveMatches(t.id, { upsert: [], remove: [], status: "completed", baseRevision: t.revision }));
        toast("success", "Tournament completed");
      },
    };
  }, [t, sport, setView]);

  if (!sport || !ctx) return <EmptyState emoji="🤔" title="Unknown game">This tournament uses a custom game that isn't available any more.</EmptyState>;

  const admin = t.viewer.isAdmin;
  const current: TabId = TAB_IDS.includes(tab as TabId) && (tab !== "manage" || admin) ? (tab as TabId) : "overview";
  const tabs = [
    { id: "overview" as const, label: "Overview" },
    { id: "players" as const, label: t.config.kind === "team" ? "Teams" : "Players", badge: String(t.entries.length || t.players.length) },
    { id: "fixtures" as const, label: "Fixtures" },
    { id: "standings" as const, label: "Standings" },
    { id: "rules" as const, label: "Rules" },
    ...(admin ? [{ id: "manage" as const, label: "Manage" }] : []),
  ];
  const progress = computeProgress(t.config, t.entries, t.matches);
  const refresh = () => {
    invalidate(key);
    toast("info", "Refreshed");
  };

  return (
    <TournamentProvider value={ctx}>
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
          <div className="min-w-0">
            <p className="text-sm text-gray-500">{sport.emoji} {sport.name} · by {t.ownerName} · {formatDate(t.createdAt)}</p>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-800 break-words" data-testid="tournament-title">{t.name}</h1>
            {(t.startsAt || t.venue) && (
              <p className="mt-1 text-sm font-medium text-slate-700 flex flex-wrap gap-x-3 gap-y-1" data-testid="tournament-when">
                {t.startsAt && <span>🗓 {formatSchedule(t.startsAt, t.endsAt)}</span>}
                {t.venue && <span>📍 {t.venue}</span>}
              </p>
            )}
            <div className="flex flex-wrap gap-2 mt-2">
              <Badge tone={t.status === "completed" ? "green" : t.status === "live" ? "indigo" : "amber"}>{progress.label}</Badge>
              {scheduleStatus(t.startsAt, t.endsAt) === "now" && t.status !== "completed" && <Badge tone="green">On now</Badge>}
              {admin && <Badge tone="indigo">You organise this</Badge>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <ShareInviteButton t={t} sport={sport} organiser={admin} />
            <AddToCalendarButton t={t} sport={sport} />
            <Button variant="secondary" size="sm" onClick={refresh}>↻ Refresh</Button>
          </div>
        </div>
        <Tabs tabs={tabs} value={current} onChange={(next) => navigate(`/t/${id}${next === "overview" ? "" : `/${next}`}`)} />
        <div className="mt-5" role="tabpanel">
          {current === "overview" && <OverviewTab />}
          {current === "players" && <PlayersTab />}
          {current === "fixtures" && <FixturesTab />}
          {current === "standings" && <StandingsTab />}
          {current === "rules" && <RulesTab />}
          {current === "manage" && <ManageTab />}
        </div>
      </div>
    </TournamentProvider>
  );
}
