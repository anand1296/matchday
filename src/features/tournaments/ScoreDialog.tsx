import { useState } from "react";
import { Badge, Button, Modal, cx } from "../../components/ui.tsx";
import { describeGameRule, evaluateMatch, gamesToWin } from "../../engine/scoring.ts";
import { submitResult, clearResult } from "../../engine/lifecycle.ts";
import type { Colour, Match, MatchResult, Rubber, Scoring, Side, SimpleResult } from "../../engine/types.ts";
import { toast, toastError } from "../../state/toast.ts";
import { useTournamentCtx } from "./context.tsx";

/* --------------------------------------------------------------- inputs */

function NumberBox({ value, onChange, label }: { value: number | undefined; onChange: (v: number | undefined) => void; label: string }) {
  return (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      aria-label={label}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
      className="w-20! text-center tabular"
    />
  );
}

const ColourTag = ({ colour }: { colour?: Colour }) =>
  colour ? <span title={colour === "white" ? "White" : "Black"} aria-label={colour} className="text-lg leading-none">{colour === "white" ? "♔" : "♚"}</span> : null;

function GamesInput({ scoring, value, onChange, aLabel, bLabel }: { scoring: Scoring; value: SimpleResult; onChange: (v: SimpleResult) => void; aLabel: string; bLabel: string }) {
  const rule = scoring.sets!;
  const [rows, setRows] = useState<[number | undefined, number | undefined][]>(() => (value.games?.length ? value.games : [[undefined, undefined]]));
  const push = (next: typeof rows) => {
    setRows(next);
    const games = next.filter((r): r is [number, number] => r[0] !== undefined && r[1] !== undefined);
    onChange({ ...value, games: games.length ? games : undefined });
  };
  return (
    <div>
      <p className="text-xs text-gray-500 mb-2">
        Best of {rule.bestOf} · {describeGameRule(rule)}. Enter every game until someone wins {gamesToWin(rule)}.
      </p>
      <div className="grid grid-cols-[auto_1fr_1fr] gap-x-3 gap-y-2 items-center">
        <span />
        <span className="text-xs font-medium text-gray-600 truncate">{aLabel}</span>
        <span className="text-xs font-medium text-gray-600 truncate">{bLabel}</span>
        {rows.map((row, i) => (
          <div key={i} className="contents">
            <span className="text-sm text-gray-500">Game {i + 1}</span>
            <NumberBox label={`Game ${i + 1} ${aLabel}`} value={row[0]} onChange={(v) => push(rows.map((r, j) => (j === i ? [v, r[1]] : r)))} />
            <NumberBox label={`Game ${i + 1} ${bLabel}`} value={row[1]} onChange={(v) => push(rows.map((r, j) => (j === i ? [r[0], v] : r)))} />
          </div>
        ))}
      </div>
      <div className="flex gap-2 mt-2">
        <Button size="sm" variant="secondary" disabled={rows.length >= rule.bestOf} onClick={() => setRows([...rows, [undefined, undefined]])}>
          ＋ Add game
        </Button>
        {rows.length > 1 && (
          <Button size="sm" variant="ghost" onClick={() => push(rows.slice(0, -1))}>
            Remove last
          </Button>
        )}
      </div>
    </div>
  );
}

function SimpleScoreInput({
  scoring,
  value,
  onChange,
  aLabel,
  bLabel,
  aColour,
}: {
  scoring: Scoring;
  value: SimpleResult;
  onChange: (v: SimpleResult) => void;
  aLabel: string;
  bLabel: string;
  aColour?: Colour;
}) {
  if (scoring.kind === "score") {
    return (
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-sm font-medium truncate max-w-40">{aLabel}</span>
        <NumberBox label={`${aLabel} ${scoring.unit}`} value={value.scoreA} onChange={(v) => onChange({ ...value, scoreA: v })} />
        <span className="text-gray-400">–</span>
        <NumberBox label={`${bLabel} ${scoring.unit}`} value={value.scoreB} onChange={(v) => onChange({ ...value, scoreB: v })} />
        <span className="text-sm font-medium truncate max-w-40">{bLabel}</span>
      </div>
    );
  }
  if (scoring.kind === "sets") return <GamesInput scoring={scoring} value={value} onChange={onChange} aLabel={aLabel} bLabel={bLabel} />;
  const bColour: Colour | undefined = aColour ? (aColour === "white" ? "black" : "white") : undefined;
  const options: { v: Side | "draw"; label: React.ReactNode }[] = [
    { v: "a", label: <span className="inline-flex items-center gap-1"><ColourTag colour={aColour} /> {aLabel} wins</span> },
    ...(scoring.allowDraw ? [{ v: "draw" as const, label: <span>½ Draw</span> }] : []),
    { v: "b", label: <span className="inline-flex items-center gap-1"><ColourTag colour={bColour} /> {bLabel} wins</span> },
  ];
  return (
    <div role="radiogroup" aria-label="Result" className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button type="button"
          key={o.v}
          role="radio"
          aria-checked={value.outcome === o.v}
          onClick={() => onChange({ ...value, outcome: o.v })}
          className={cx("px-3 py-2 rounded-xl text-sm border", value.outcome === o.v ? "bg-emerald-600 text-white border-emerald-600" : "bg-white border-gray-300 hover:border-emerald-400")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function ResultText({ scoring, value }: { scoring: Scoring; value: SimpleResult | null }) {
  if (!value) return <span className="text-gray-400">Not played</span>;
  if (value.forfeit) return <span>Walkover</span>;
  if (scoring.kind === "score") return <span className="tabular">{value.scoreA ?? 0} – {value.scoreB ?? 0}</span>;
  if (scoring.kind === "sets") return <span className="tabular">{(value.games ?? []).map(([a, b]) => `${a}-${b}`).join(", ") || "Not played"}</span>;
  return <span>{value.outcome === "a" ? "1 – 0" : value.outcome === "b" ? "0 – 1" : value.outcome === "draw" ? "½ – ½" : "Not played"}</span>;
}

/* ---------------------------------------------------------------- dialog */

export function ScoreDialog({ match, onClose }: { match: Match | null; onClose: () => void }) {
  return (
    <Modal open={!!match} title={match ? `${match.roundLabel}` : ""} onClose={onClose} wide>
      {match && <ScoreForm key={match.id + JSON.stringify(match.result) + (match.rubbers?.map((r) => r.result ? 1 : 0).join("") ?? "")} match={match} onClose={onClose} />}
    </Modal>
  );
}

function ScoreForm({ match, onClose }: { match: Match; onClose: () => void }) {
  const { t, sport, entries, players, entryName, playerName, saveMatches } = useTournamentCtx();
  const editable = t.viewer.isAdmin && t.status !== "registration";
  const [result, setResult] = useState<MatchResult>(match.result ?? {});
  const [rubbers, setRubbers] = useState<Rubber[] | undefined>(match.rubbers);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const knockout = match.stage === "knockout";
  const aName = entryName(match.a);
  const bName = entryName(match.b);
  const candidate: Match = { ...match, result, rubbers };
  const evaluation = evaluateMatch(candidate, t.config, knockout);
  const teamTie = t.config.teamTie.mode !== "direct";
  const entryA = match.a ? entries.get(match.a) : undefined;
  const entryB = match.b ? entries.get(match.b) : undefined;
  const hasResult = !!match.result || !!match.rubbers?.some((r) => r.result);
  const locked = !!result.forfeit;

  const setRubber = (id: string, patch: Partial<Rubber>) => setRubbers((list) => list?.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const save = async () => {
    setBusy(true);
    setError("");
    const out = submitResult(t.matches, t.entries, t.config, match.id, { result, rubbers });
    if (!out.ok) {
      setError(out.error);
      setBusy(false);
      return;
    }
    try {
      if (await saveMatches(out.matches)) {
        const saved = out.matches.find((m) => m.id === match.id);
        toast("success", saved?.status === "completed" ? "Result saved" : "Progress saved");
        onClose();
      }
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    const out = clearResult(t.matches, t.entries, t.config, match.id);
    if (!out.ok) {
      setError(out.error);
      setBusy(false);
      return;
    }
    try {
      if (await saveMatches(out.matches)) {
        toast("info", "Result cleared");
        onClose();
      }
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const lineupSelect = (rubber: Rubber, side: Side) => {
    const entry = side === "a" ? entryA : entryB;
    const chosen = side === "a" ? rubber.aPlayers : rubber.bPlayers;
    const slots = rubber.kind === "doubles" ? 2 : 1;
    const label = side === "a" ? aName : bName;
    return (
      <div className="flex gap-1 flex-wrap items-center">
        {Array.from({ length: slots }, (_, i) =>
          editable && !rubber.result && !hasResult ? (
            <select
              key={i}
              aria-label={`${rubber.label} ${label} player ${i + 1}`}
              value={chosen[i] ?? ""}
              onChange={(e) => {
                const next = [...chosen];
                next[i] = e.target.value;
                setRubber(rubber.id, side === "a" ? { aPlayers: next.filter(Boolean) } : { bPlayers: next.filter(Boolean) });
              }}
              className="max-w-40! py-1! text-sm!"
            >
              <option value="">Choose…</option>
              {(entry?.playerIds ?? []).map((pid) => (
                <option key={pid} value={pid}>
                  {playerName(pid)}
                </option>
              ))}
            </select>
          ) : (
            <span key={i} className="text-sm">
              {chosen[i] ? playerName(chosen[i]) : "–"}
              {i < slots - 1 ? " /" : ""}
            </span>
          ),
        )}
      </div>
    );
  };

  void players;
  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <p className="font-bold text-lg text-slate-800 truncate">
            <ColourTag colour={match.aColour} /> {aName}
          </p>
          <p className="text-gray-400 text-sm">vs</p>
          <p className="font-bold text-lg text-slate-800 truncate">
            <ColourTag colour={match.aColour ? (match.aColour === "white" ? "black" : "white") : undefined} /> {bName}
          </p>
        </div>
        <div className="text-right">
          {match.status === "completed" ? <Badge tone="green">Final</Badge> : <Badge>{match.a && match.b ? "To play" : "Waiting"}</Badge>}
          {match.winner && <p className="text-sm mt-1">🏅 {entryName(match.winner)}</p>}
        </div>
      </div>

      {!match.a || !match.b ? (
        <p className="text-sm text-gray-600">This match is waiting for earlier results.</p>
      ) : (
        <>
          {!teamTie && !locked && (
            editable ? (
              <SimpleScoreInput scoring={t.config.scoring} value={result} onChange={(v) => setResult({ ...result, ...v })} aLabel={aName} bLabel={bName} aColour={match.aColour} />
            ) : (
              <p className="text-lg font-semibold">
                <ResultText scoring={t.config.scoring} value={match.result} />
              </p>
            )
          )}

          {teamTie && rubbers && !locked && (
            <div className="grid gap-2">
              <p className="text-sm text-gray-600">
                {t.config.teamTie.mode === "boards" ? "One game per board. Most board points wins the match." : `First to ${Math.floor(rubbers.length / 2) + 1} rubbers wins the tie. Rubbers after that are optional.`}
                {" "}Now: <strong className="tabular">{evaluation.aUnits} – {evaluation.bUnits}</strong>
              </p>
              {rubbers.map((r, idx) => {
                const done = evaluateMatchRubberDone(r, t.config.scoring);
                return (
                  <details key={r.id} open={!done && (idx === 0 || !!rubbers[idx - 1].result)} className="rounded-xl border border-gray-200 px-3 py-2">
                    <summary className="cursor-pointer flex items-center justify-between gap-2 text-sm font-medium">
                      <span>
                        {r.label} <ColourTag colour={r.aColour} />
                      </span>
                      <span className="text-gray-600 font-normal">
                        <ResultText scoring={t.config.scoring} value={r.result} />
                      </span>
                    </summary>
                    <div className="mt-3 grid gap-3">
                      <div className="grid sm:grid-cols-2 gap-2 text-sm">
                        <div>
                          <p className="text-xs text-gray-500">{aName}</p>
                          {lineupSelect(r, "a")}
                        </div>
                        <div>
                          <p className="text-xs text-gray-500">{bName}</p>
                          {lineupSelect(r, "b")}
                        </div>
                      </div>
                      {editable && (
                        <SimpleScoreInput
                          scoring={t.config.scoring}
                          value={r.result ?? {}}
                          onChange={(v) => setRubber(r.id, { result: v.games?.length || v.outcome || v.scoreA !== undefined ? v : null })}
                          aLabel={r.aPlayers.map(playerName).join(" / ") || aName}
                          bLabel={r.bPlayers.map(playerName).join(" / ") || bName}
                          aColour={r.aColour}
                        />
                      )}
                    </div>
                  </details>
                );
              })}
            </div>
          )}

          {editable && (
            <div className="mt-4 flex items-center gap-2 text-sm">
              <label htmlFor="walkover" className="text-gray-600">
                Walkover:
              </label>
              <select
                id="walkover"
                value={result.forfeit ?? ""}
                onChange={(e) => setResult({ ...result, forfeit: (e.target.value || undefined) as Side | undefined })}
                className="max-w-56!"
              >
                <option value="">Played normally</option>
                <option value="a">{aName} didn't show</option>
                <option value="b">{bName} didn't show</option>
              </select>
            </div>
          )}

          {evaluation.needsTiebreak && editable && (
            <div className="mt-4 rounded-xl bg-amber-50 border border-amber-100 p-3">
              <p className="text-sm font-medium text-amber-900 mb-2">Level! Knockout matches need a winner: {sport.knockoutTiebreak}.</p>
              <div role="radiogroup" aria-label="Tiebreak winner" className="flex gap-2 flex-wrap">
                {(["a", "b"] as const).map((s) => (
                  <button type="button"
                    key={s}
                    role="radio"
                    aria-checked={result.tiebreakWinner === s}
                    onClick={() => setResult({ ...result, tiebreakWinner: s })}
                    className={cx("px-3 py-2 rounded-xl text-sm border", result.tiebreakWinner === s ? "bg-amber-500 text-white border-amber-500" : "bg-white border-amber-200")}
                  >
                    {s === "a" ? aName : bName} won the tiebreak
                  </button>
                ))}
              </div>
            </div>
          )}
          {evaluation.needsTiebreak && !editable && <p className="text-sm text-amber-800 mt-3">Level after regulation: waiting for the tiebreak.</p>}
        </>
      )}

      {(error || evaluation.error) && (
        <p role="alert" className="text-sm text-red-600 mt-3">
          {error || evaluation.error}
        </p>
      )}

      {editable && match.a && match.b && (
        <div className="flex flex-wrap justify-end gap-2 mt-5 pt-4 border-t border-gray-100">
          {hasResult && (
            <Button variant="danger" disabled={busy} onClick={() => void clear()}>
              Clear result
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !!evaluation.error} onClick={() => void save()}>
            {busy ? "Saving…" : "Save result"}
          </Button>
        </div>
      )}
    </div>
  );
}

function evaluateMatchRubberDone(rubber: Rubber, scoring: Scoring): boolean {
  if (!rubber.result) return false;
  if (scoring.kind === "outcome") return !!rubber.result.outcome;
  if (scoring.kind === "sets" && scoring.sets) {
    const needed = gamesToWin(scoring.sets);
    let a = 0;
    let b = 0;
    for (const [x, y] of rubber.result.games ?? []) {
      if (x > y) a++;
      else b++;
    }
    return a >= needed || b >= needed;
  }
  return true;
}
