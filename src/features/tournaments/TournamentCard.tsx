import { Badge, Card } from "../../components/ui.tsx";
import { FORMAT_INFO } from "../../engine/config.ts";
import { formatDateTime, plural, timeLeft } from "../../lib/format.ts";
import { formatSchedule } from "../../lib/schedule.ts";
import type { TournamentSummary } from "../../platform/types.ts";
import { href } from "../../state/route.ts";
import { useSport } from "../../state/session.ts";

const KIND = { single: "Singles", double: "Doubles", team: "Teams" } as const;

export function statusBadge(status: TournamentSummary["status"], deadline: string) {
  const open = status === "registration" && new Date(deadline).getTime() > Date.now();
  if (status === "completed") return <Badge tone="gray">🏁 Completed</Badge>;
  if (status === "live") return <Badge tone="indigo">🔴 Live</Badge>;
  return open ? <Badge tone="green">Open to join</Badge> : <Badge tone="amber">Registration closed</Badge>;
}

export function TournamentCard({ t }: { t: TournamentSummary }) {
  const sport = useSport(t.sportId);
  const unit = t.kind === "team" ? "team" : t.kind === "double" ? "pair" : "player";
  return (
    <a href={href(`/t/${t.id}`)} className="block group hover:no-underline" data-testid="tournament-card">
      <Card className="h-full group-hover:border-emerald-300 group-hover:shadow-md transition">
        <div className="flex items-start justify-between gap-2">
          <span className="text-3xl">{sport?.emoji ?? "🏆"}</span>
          {statusBadge(t.status, t.registrationDeadline)}
        </div>
        <h3 className="text-lg font-bold text-slate-800 mt-1">{t.name}</h3>
        <p className="text-sm text-gray-600">
          {sport?.name ?? t.sportId} · {KIND[t.kind]} · {FORMAT_INFO[t.format].name}
        </p>
        {(t.startsAt || t.venue) && (
          <p className="text-sm font-medium text-slate-700 mt-2">
            {t.startsAt && <span className="block">🗓 {formatSchedule(t.startsAt, t.endsAt)}</span>}
            {t.venue && <span className="block truncate">📍 {t.venue}</span>}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 mt-3">
          <span>👥 {plural(t.participants, unit)}</span>
          {t.status === "registration" && <span title={formatDateTime(t.registrationDeadline)}>⏳ {timeLeft(t.registrationDeadline)}</span>}
          <span>by {t.ownerName}</span>
        </div>
      </Card>
    </a>
  );
}
