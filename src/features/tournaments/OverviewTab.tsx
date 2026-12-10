import { Badge, Card, SectionTitle } from "../../components/ui.tsx";
import { FORMAT_INFO, describeFormat, describeScoring, describeTeamTie } from "../../engine/config.ts";
import { computeProgress } from "../../engine/lifecycle.ts";
import { formatDateTime, plural } from "../../lib/format.ts";
import { formatSchedule } from "../../lib/schedule.ts";
import { JoinPanel } from "./JoinPanel.tsx";
import { MyMatches } from "./MyMatches.tsx";
import { NextSteps } from "./NextSteps.tsx";
import { useTournamentCtx } from "./context.tsx";

export function Podium({ podium }: { podium: (string | null)[] }) {
  const { entryName } = useTournamentCtx();
  const medals = ["🥇", "🥈", "🥉"];
  return (
    <ol className="grid sm:grid-cols-3 gap-3" aria-label="Podium">
      {podium.map(
        (id, i) =>
          id && (
            <li key={id} className="rounded-2xl bg-white border border-amber-100 p-4 text-center shadow-sm">
              <div className="text-4xl">{medals[i]}</div>
              <div className="font-bold text-slate-800 mt-1" data-testid={i === 0 ? "champion" : undefined}>
                {entryName(id)}
              </div>
              <div className="text-xs text-gray-500">{["Champion", "Runner-up", "Third place"][i]}</div>
            </li>
          ),
      )}
    </ol>
  );
}

export function OverviewTab() {
  const { t, sport } = useTournamentCtx();
  const progress = computeProgress(t.config, t.entries, t.matches);
  const unit = t.config.kind === "team" ? "team" : t.config.kind === "double" ? "pair" : "player";
  return (
    <div className="grid gap-5">
      {t.status === "completed" && progress.champion && (
        <Card className="bg-linear-to-br from-amber-50 to-white border-amber-100">
          <SectionTitle>🏆 Final result</SectionTitle>
          <Podium podium={progress.podium.length ? progress.podium : [progress.champion]} />
        </Card>
      )}
      {t.viewer.isAdmin && <NextSteps />}
      <MyMatches />
      {t.status !== "completed" && <JoinPanel />}
      <div className="grid md:grid-cols-2 gap-5">
        <Card>
          <SectionTitle>At a glance</SectionTitle>
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
            <dt className="text-gray-500">Game</dt>
            <dd>
              {sport.emoji} {sport.name}
            </dd>
            <dt className="text-gray-500">Players</dt>
            <dd>{t.config.kind === "single" ? "Singles" : t.config.kind === "double" ? "Doubles" : `Teams of up to ${t.config.teamSize}`}</dd>
            {t.config.teamTie.mode !== "direct" && (
              <>
                <dt className="text-gray-500">Team tie</dt>
                <dd>{describeTeamTie(t.config)}</dd>
              </>
            )}
            <dt className="text-gray-500">Format</dt>
            <dd>{describeFormat(t.config)}</dd>
            <dt className="text-gray-500">Scoring</dt>
            <dd>{describeScoring(t.config.scoring)}</dd>
            <dt className="text-gray-500">Entered</dt>
            <dd data-testid="entered">
              {t.config.kind === "single" ? plural(t.entries.length, unit) : `${plural(t.players.length, "player")} · ${plural(t.entries.length, unit)}`}
              {t.maxEntries ? ` (max ${t.maxEntries} ${unit}s)` : ""}
            </dd>
            {t.startsAt && (
              <>
                <dt className="text-gray-500">When</dt>
                <dd>{formatSchedule(t.startsAt, t.endsAt)}</dd>
              </>
            )}
            {t.venue && (
              <>
                <dt className="text-gray-500">Where</dt>
                <dd>{t.venue}</dd>
              </>
            )}
            <dt className="text-gray-500">Registration</dt>
            <dd>closes {formatDateTime(t.registrationDeadline)}</dd>
            <dt className="text-gray-500">Organisers</dt>
            <dd>{t.admins.map((a) => `@${a.username}`).join(", ")}</dd>
          </dl>
        </Card>
        <Card>
          <SectionTitle aside={<Badge tone="indigo">{progress.label}</Badge>}>Where things stand</SectionTitle>
          <p className="text-sm text-gray-700 mb-2">
            {FORMAT_INFO[t.config.format].emoji} <strong>{FORMAT_INFO[t.config.format].name}.</strong> {FORMAT_INFO[t.config.format].blurb}
          </p>
          {t.description && <p className="text-sm text-gray-600 border-t border-gray-100 pt-2 mt-2 whitespace-pre-line">{t.description}</p>}
        </Card>
      </div>
    </div>
  );
}
