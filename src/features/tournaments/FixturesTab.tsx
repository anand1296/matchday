import { useState } from "react";
import { Badge, Button, Card, EmptyState, SectionTitle, cx } from "../../components/ui.tsx";
import {
  addExtraLeagueRound,
  addSwissRound,
  advanceGroupsToKnockout,
  advanceLeagueToKnockout,
  computeProgress,
  removeLastSwissRound,
  type Advance,
} from "../../engine/lifecycle.ts";
import { stagesOf, stageTitle } from "../../engine/matches.ts";
import { restingEntries } from "../../engine/roundRobin.ts";
import { evaluateMatch, summariseResult } from "../../engine/scoring.ts";
import type { Match } from "../../engine/types.ts";
import { toast, toastError } from "../../state/toast.ts";
import { useTournamentCtx } from "./context.tsx";
import { ScoreDialog } from "./ScoreDialog.tsx";

/* ---------------------------------------------------------------- cards */

export function MatchCard({ match, onOpen, mine }: { match: Match; onOpen: (m: Match) => void; mine: boolean }) {
  const { t, entryName } = useTournamentCtx();
  const done = match.status === "completed";
  const ready = !!match.a && !!match.b && !match.bye;
  const winnerSide = match.winner && match.winner === match.a ? "a" : match.winner && match.winner === match.b ? "b" : null;
  const evalResult = ready && done ? evaluateMatch(match, t.config, match.stage === "knockout") : null;
  const lineClass = (side: "a" | "b") => cx("truncate", winnerSide === side ? "font-bold text-emerald-800" : done && winnerSide ? "text-gray-500" : "text-slate-800");
  const rubbersDone = match.rubbers?.filter((r) => r.result).length ?? 0;
  return (
    <button type="button"
      onClick={() => onOpen(match)}
      disabled={match.bye}
      data-testid="match-card"
      data-match-id={match.id}
      aria-label={`${entryName(match.a, "TBD")} versus ${entryName(match.b, "TBD")}`}
      className={cx(
        "w-full text-left rounded-xl border bg-white p-3 hover:border-emerald-400 hover:shadow-sm disabled:hover:border-gray-200 disabled:cursor-default",
        mine ? "border-indigo-300 ring-2 ring-indigo-100" : "border-gray-200",
      )}
    >
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className={lineClass("a")}>{entryName(match.a, match.aFrom ? "TBD" : "—")}</span>
        <span className="tabular text-gray-600 shrink-0">{done && evalResult ? summariseResult(match, t.config).split(" - ")[0] : ""}</span>
      </div>
      <div className="flex items-center justify-between gap-3 text-sm mt-1">
        <span className={lineClass("b")}>{match.bye ? "Bye" : entryName(match.b, match.bFrom ? "TBD" : "—")}</span>
        <span className="tabular text-gray-600 shrink-0">{done && evalResult ? summariseResult(match, t.config).split(" - ")[1] : ""}</span>
      </div>
      <div className="flex items-center justify-between gap-2 mt-2 text-xs text-gray-500">
        <span>
          {match.bye ? "Free pass" : done ? (match.winner ? `Won by ${entryName(match.winner)}` : "Draw") : ready ? (rubbersDone > 0 ? `${rubbersDone}/${match.rubbers?.length} played` : "To play") : "Waiting"}
        </span>
        {ready && !done && t.viewer.isAdmin && t.status !== "registration" && <Badge tone="green">Enter score</Badge>}
        {ready && done && match.result?.tiebreakWinner && <Badge tone="amber">tiebreak</Badge>}
        {match.result?.forfeit && <Badge tone="amber">walkover</Badge>}
      </div>
    </button>
  );
}

export function Bracket({ matches, onOpen, mineIds }: { matches: Match[]; onOpen: (m: Match) => void; mineIds: Set<string> }) {
  const main = matches.filter((m) => m.roundLabel !== "Third place");
  const third = matches.find((m) => m.roundLabel === "Third place");
  const rounds = [...new Set(main.map((m) => m.round))].sort((x, y) => x - y);
  return (
    <div>
      <div className="flex gap-5 overflow-x-auto pb-3" role="group" aria-label="Knockout bracket">
        {rounds.map((round) => {
          const ms = main.filter((m) => m.round === round).sort((x, y) => x.index - y.index);
          return (
            <div key={round} className="min-w-56 flex flex-col">
              <h4 className="text-sm font-semibold text-slate-700 mb-2 text-center">{ms[0].roundLabel}</h4>
              <div className="flex flex-col justify-around gap-3 flex-1">
                {ms.map((m) => (
                  <MatchCard key={m.id} match={m} onOpen={onOpen} mine={(!!m.a && mineIds.has(m.a)) || (!!m.b && mineIds.has(m.b))} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {third && (
        <div className="max-w-xs mt-3">
          <h4 className="text-sm font-semibold text-slate-700 mb-2">Third place</h4>
          <MatchCard match={third} onOpen={onOpen} mine={(!!third.a && mineIds.has(third.a)) || (!!third.b && mineIds.has(third.b))} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------ admin next steps */

function StageActions() {
  const { t, saveMatches, finish } = useTournamentCtx();
  const progress = computeProgress(t.config, t.entries, t.matches);
  const [qualifiers, setQualifiers] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const action = progress.actions[0];
  const swissRounds = t.matches.filter((m) => m.stage === "swiss");
  const lastSwiss = Math.max(0, ...swissRounds.map((m) => m.round));
  const canRemoveSwiss = t.config.format === "swiss" && lastSwiss > 1 && !t.matches.filter((m) => m.stage === "swiss" && m.round === lastSwiss).some((m) => !m.bye && m.result);

  const apply = async (out: Advance, message: string) => {
    if (!out.ok) {
      toastError(new Error(out.error));
      return;
    }
    setBusy(true);
    try {
      if (await saveMatches(out.matches)) toast("success", message);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  };

  if (!action && !canRemoveSwiss) return null;
  return (
    <Card className="bg-indigo-50/70 border-indigo-100 mb-5">
      <SectionTitle>👉 What's next?</SectionTitle>
      {action?.type === "swiss_round" && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-indigo-900 flex-1 min-w-48">Round {action.round - 1} is complete. Pair round {action.round}: players with similar scores meet, nobody plays the same opponent twice.</p>
          <Button disabled={busy} onClick={() => void apply(addSwissRound(t.matches, t.entries, t.config), `Round ${action.round} paired`)}>
            Pair round {action.round}
          </Button>
        </div>
      )}
      {action?.type === "league_choice" && (
        <div className="grid gap-3">
          <p className="text-sm text-indigo-900">The league is complete. How should it end?</p>
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-white p-3 border border-indigo-100">
              <p className="font-semibold text-sm mb-1">Advance to knockouts</p>
              <label htmlFor="ko-qual" className="text-xs text-gray-500">
                Teams going through
              </label>
              <select id="ko-qual" value={qualifiers ?? action.qualifiers} onChange={(e) => setQualifiers(Number(e.target.value))} className="mb-2">
                {[2, 4, 8, 16].filter((n) => n <= action.maxQualifiers).map((n) => (
                  <option key={n} value={n}>
                    Top {n} · {n === 2 ? "final" : n === 4 ? "semi-finals + final" : n === 8 ? "quarter-finals…" : "round of 16…"}
                  </option>
                ))}
              </select>
              <Button size="sm" disabled={busy} onClick={() => void apply(advanceLeagueToKnockout(t.matches, t.entries, t.config, qualifiers ?? action.qualifiers), "Knockout stage drawn")}>
                Draw knockouts
              </Button>
            </div>
            <div className="rounded-xl bg-white p-3 border border-indigo-100">
              <p className="font-semibold text-sm mb-1">One more round</p>
              <p className="text-xs text-gray-500 mb-2">Everyone plays everyone once more; the table then carries both rounds.</p>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void apply(addExtraLeagueRound(t.matches, t.entries, t.config), "Extra round added")}>
                Add another round
              </Button>
            </div>
            <div className="rounded-xl bg-white p-3 border border-indigo-100">
              <p className="font-semibold text-sm mb-1">Table leader wins</p>
              <p className="text-xs text-gray-500 mb-2">Finish the tournament now. The top of the table is champion.</p>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || t.status === "completed"}
                onClick={() => void finish().catch(toastError)}
              >
                Finish tournament
              </Button>
            </div>
          </div>
        </div>
      )}
      {action?.type === "groups_to_knockout" && (
        <div className="flex flex-wrap items-end gap-3">
          <p className="text-sm text-indigo-900 flex-1 min-w-48">The group stage is complete. Group winners meet runners-up in the knockout bracket.</p>
          <div>
            <label htmlFor="grp-adv" className="text-xs text-gray-500 block">
              Advance per group
            </label>
            <select id="grp-adv" value={qualifiers ?? action.advance} onChange={(e) => setQualifiers(Number(e.target.value))}>
              {Array.from({ length: action.maxAdvance }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  Top {n}
                </option>
              ))}
            </select>
          </div>
          <Button disabled={busy} onClick={() => void apply(advanceGroupsToKnockout(t.matches, t.entries, t.config, qualifiers ?? action.advance), "Knockout stage drawn")}>
            Draw knockouts
          </Button>
        </div>
      )}
      {canRemoveSwiss && (
        <div className={cx("flex justify-end", action && "mt-3")}>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void apply(removeLastSwissRound(t.matches), `Round ${lastSwiss} removed`)}>
            ↩ Remove round {lastSwiss} to re-pair
          </Button>
        </div>
      )}
    </Card>
  );
}

/* ----------------------------------------------------------------- tab */

export function FixturesTab() {
  const { t, entries } = useTournamentCtx();
  const [open, setOpen] = useState<Match | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);
  const mineIds = new Set(t.entries.filter((e) => t.viewer.playerId && e.playerIds.includes(t.viewer.playerId)).map((e) => e.id));
  const stages = stagesOf(t.matches);
  // Always show the freshest copy of the open match (it changes after saving).
  const current = open ? (t.matches.find((m) => m.id === open.id) ?? open) : null;

  if (t.matches.length === 0) {
    return (
      <EmptyState emoji="🗓️" title={t.status === "registration" ? "The draw hasn't been made yet" : "No matches"}>
        {t.status === "registration" ? "Fixtures appear here as soon as the organiser closes registration and draws the tournament." : ""}
      </EmptyState>
    );
  }
  return (
    <div>
      {t.viewer.isAdmin && <StageActions />}
      {mineIds.size > 0 && (
        <label className="flex items-center gap-2 text-sm mb-4">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
          Only my matches
        </label>
      )}
      <div className="grid gap-8">
        {stages.map((stage) => {
          const stageMatches = t.matches.filter((m) => m.stage === stage);
          const visible = onlyMine ? stageMatches.filter((m) => (m.a && mineIds.has(m.a)) || (m.b && mineIds.has(m.b))) : stageMatches;
          if (visible.length === 0) return null;
          if (stage === "knockout") {
            return (
              <section key={stage}>
                <SectionTitle>🪜 Knockout bracket</SectionTitle>
                <Bracket matches={visible} onOpen={setOpen} mineIds={mineIds} />
              </section>
            );
          }
          const rounds = [...new Set(visible.map((m) => m.round))].sort((x, y) => x - y);
          const stageIds = [...new Set(stageMatches.flatMap((m) => [m.a, m.b]).filter((x): x is string => !!x))];
          return (
            <section key={stage}>
              <SectionTitle>{stageTitle(stage)}</SectionTitle>
              <div className="grid gap-5">
                {rounds.map((round) => {
                  const ms = visible.filter((m) => m.round === round).sort((x, y) => x.index - y.index);
                  const resting = stage === "swiss" ? [] : restingEntries(t.matches, stageIds, stage, round);
                  return (
                    <div key={round}>
                      <h3 className="text-sm font-semibold text-slate-600 mb-2">
                        {ms[0].roundLabel}
                        {resting.length > 0 && !onlyMine && <span className="font-normal text-gray-500"> · resting: {resting.map((id) => entries.get(id)?.name).join(", ")}</span>}
                      </h3>
                      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {ms.map((m) => (
                          <MatchCard key={m.id} match={m} onOpen={setOpen} mine={(!!m.a && mineIds.has(m.a)) || (!!m.b && mineIds.has(m.b))} />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      <ScoreDialog match={current} onClose={() => setOpen(null)} />
    </div>
  );
}

