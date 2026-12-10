import { useState } from "react";
import { Badge, Button, Card, Choice, Field, Segmented, Stepper, cx } from "../../components/ui.tsx";
import { FORMAT_INFO, configProblems, defaultConfigFor, describeFormat, describeScoring, describeTeamTie } from "../../engine/config.ts";
import type { FormatKind, ParticipantKind, RubberKind, SportDef, TournamentConfig } from "../../engine/types.ts";
import { canCreateTournaments } from "../../platform/types.ts";
import { formatDateTime, fromLocalInput, toLocalInput } from "../../lib/format.ts";
import { draftFrom, draftToSchedule, formatSchedule, type ScheduleDraft } from "../../lib/schedule.ts";
import { scheduleProblem } from "../../platform/validate.ts";
import { href, navigate, useRoute } from "../../state/route.ts";
import { invalidate } from "../../state/resource.ts";
import { getApi, useSports, useUser } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";
import { ScheduleFields } from "./ScheduleFields.tsx";

const STEPS = ["Game", "Who plays", "Format", "Details", "Review"];
const KIND_INFO: Record<ParticipantKind, { title: string; emoji: string; blurb: string }> = {
  single: { title: "Singles", emoji: "🧍", blurb: "Every player competes on their own." },
  double: { title: "Doubles", emoji: "👯", blurb: "Pairs compete together. Players join and get paired." },
  team: { title: "Teams", emoji: "🛡️", blurb: "Teams of players compete, optionally as multi-match ties." },
};

function defaultDeadline(): string {
  const d = new Date(Date.now() + 3 * 24 * 3600_000);
  d.setMinutes(0, 0, 0);
  return toLocalInput(d.toISOString());
}

export function CreateTournamentPage() {
  const user = useUser();
  const sports = useSports();
  const { query } = useRoute();
  const initialSport = sports.find((s) => s.id === query.get("sport")) ?? null;
  const [step, setStep] = useState(initialSport ? 1 : 0);
  const [sport, setSport] = useState<SportDef | null>(initialSport);
  const [config, setConfig] = useState<TournamentConfig | null>(
    initialSport ? defaultConfigFor(initialSport, initialSport.participantKinds[0]) : null,
  );
  const [name, setName] = useState(initialSport ? `${initialSport.name} Open` : "");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState(defaultDeadline);
  const [deadlineTouched, setDeadlineTouched] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleDraft>(() => draftFrom({ startsAt: null, endsAt: null, venue: "" }));
  const [maxEntries, setMaxEntries] = useState("");
  const [busy, setBusy] = useState(false);

  if (!user) {
    return (
      <Card className="max-w-md mx-auto text-center">
        <div className="text-4xl mb-2">🔐</div>
        <h1 className="text-xl font-bold mb-1">Sign in to run a tournament</h1>
        <p className="text-sm text-gray-600 mb-4">You'll be its organiser: you set the format, draw it and enter the scores.</p>
        <div className="flex justify-center gap-2">
          <a href={href("/signin?next=/t/new")} className="px-4 py-2 rounded-xl bg-emerald-600 text-white hover:text-white">
            Sign in
          </a>
          <a href={href("/signup?next=/t/new")} className="px-4 py-2 rounded-xl border border-gray-300">
            Sign up
          </a>
        </div>
      </Card>
    );
  }

  if (!canCreateTournaments(user)) {
    return (
      <Card className="max-w-md mx-auto text-center">
        <div className="text-4xl mb-2">👀</div>
        <h1 className="text-xl font-bold mb-1">Only admins create tournaments</h1>
        <p className="text-sm text-gray-600 mb-4">You can join any tournament that's open and follow its draw, fixtures and standings. Ask the super admin if you'd like to run one.</p>
        <a href={href("/tournaments")}>Browse tournaments</a>
      </Card>
    );
  }

  const patch = (p: Partial<TournamentConfig>) => setConfig((c) => (c ? { ...c, ...p } : c));
  const pickSport = (s: SportDef) => {
    setSport(s);
    setConfig(defaultConfigFor(s, s.participantKinds[0]));
    setName(`${s.name} Open`);
  };
  const pickKind = (kind: ParticipantKind) => sport && setConfig({ ...defaultConfigFor(sport, kind), format: config?.format && sport.formats.includes(config.format) ? config.format : sport.formats[0] });

  const problems = sport && config ? configProblems(config, sport) : [];
  const limit = maxEntries.trim() === "" ? null : Number(maxEntries);
  const deadlineMs = new Date(deadline).getTime();
  const when = draftToSchedule(schedule);
  const detailsProblem = !name.trim()
    ? "Give your tournament a name."
    : Number.isNaN(deadlineMs) || deadlineMs <= Date.now()
      ? "Pick a registration deadline in the future."
      : limit !== null && (!Number.isInteger(limit) || limit < 2 || limit > 256)
        ? "The participant limit must be between 2 and 256 (or empty for no limit)."
        : (when.problem ?? scheduleProblem(when.schedule.startsAt, when.schedule.endsAt, fromLocalInput(deadline)));

  /** Updates the schedule; if the deadline hasn't been chosen by hand, it moves to close an hour before the start. */
  const changeSchedule = (next: ScheduleDraft) => {
    setSchedule(next);
    const startsAt = draftToSchedule(next).schedule.startsAt;
    if (!deadlineTouched && startsAt) {
      const closes = new Date(new Date(startsAt).getTime() - 3600_000);
      if (closes.getTime() > Date.now() && closes.getTime() < new Date(fromLocalInput(deadline)).getTime()) setDeadline(toLocalInput(closes.toISOString()));
    }
  };

  const canNext = [!!sport, problems.length === 0, problems.length === 0, !detailsProblem, true][step];

  const create = async () => {
    if (!sport || !config) return;
    setBusy(true);
    try {
      const t = await getApi().createTournament({
        name,
        sportId: sport.id,
        description,
        config,
        registrationDeadline: fromLocalInput(deadline),
        maxEntries: limit,
        ...when.schedule,
      });
      invalidate();
      toast("success", "Tournament created. Share the link so people can join!");
      navigate(`/t/${t.id}`);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-3xl font-extrabold text-slate-800 mb-1">Create a tournament</h1>
      <p className="text-gray-600 mb-5">Five quick steps. You can change the name, deadline and limit later; the format is locked once the draw is made.</p>
      <Stepper steps={STEPS} current={step} />

      <Card>
        {step === 0 && (
          <div>
            <h2 className="text-lg font-semibold mb-3">Which game?</h2>
            <div className="grid sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Game">
              {sports.map((s) => (
                <Choice key={s.id} selected={sport?.id === s.id} onClick={() => pickSport(s)} emoji={s.emoji} title={s.name} description={s.tagline} badge={!s.builtin && <Badge tone="indigo">Custom</Badge>} />
              ))}
            </div>
            <p className="text-sm text-gray-500 mt-3">
              Something else? <a href={href("/sports/new")}>Create a custom game</a>.
            </p>
          </div>
        )}

        {step === 1 && sport && config && <WhoPlays sport={sport} config={config} patch={patch} pickKind={pickKind} />}
        {step === 2 && sport && config && <FormatStep sport={sport} config={config} patch={patch} />}

        {step === 3 && (
          <div>
            <h2 className="text-lg font-semibold mb-3">Details</h2>
            <Field label="Tournament name" htmlFor="t-name">
              <input id="t-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            </Field>
            <ScheduleFields idPrefix="t-when" value={schedule} onChange={changeSchedule} />
            <Field label="Description (optional)" htmlFor="t-desc" hint="Entry fee, house rules, what to bring…">
              <textarea id="t-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
            </Field>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Registration closes" htmlFor="t-deadline" hint="Players can join or withdraw until then.">
                <input
                  id="t-deadline"
                  type="datetime-local"
                  value={deadline}
                  onChange={(e) => {
                    setDeadline(e.target.value);
                    setDeadlineTouched(true);
                  }}
                />
              </Field>
              <Field label="Max participants (optional)" htmlFor="t-max" hint={`Counts ${config?.kind === "team" ? "teams" : config?.kind === "double" ? "pairs" : "players"}. Leave empty for no limit.`}>
                <input id="t-max" type="number" min={2} max={256} value={maxEntries} onChange={(e) => setMaxEntries(e.target.value)} />
              </Field>
            </div>
            {detailsProblem && <p className="text-sm text-amber-700">{detailsProblem}</p>}
          </div>
        )}

        {step === 4 && sport && config && (
          <div>
            <h2 className="text-lg font-semibold mb-3">Ready?</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-gray-500">Name</dt>
              <dd className="font-medium">{name}</dd>
              <dt className="text-gray-500">Game</dt>
              <dd>
                {sport.emoji} {sport.name}
              </dd>
              <dt className="text-gray-500">Players</dt>
              <dd>
                {KIND_INFO[config.kind].title}
                {config.kind === "team" && ` (up to ${config.teamSize} per team)`}
              </dd>
              {config.teamTie.mode !== "direct" && (
                <>
                  <dt className="text-gray-500">Team tie</dt>
                  <dd>{describeTeamTie(config)}</dd>
                </>
              )}
              <dt className="text-gray-500">Format</dt>
              <dd>{describeFormat(config)}</dd>
              <dt className="text-gray-500">Scoring</dt>
              <dd>{describeScoring(config.scoring)}</dd>
              <dt className="text-gray-500">Seeding</dt>
              <dd>{{ none: "Random draw", rating: "By self-rating", manual: "Manual seeds" }[config.seeding]}</dd>
              {when.schedule.startsAt && (
                <>
                  <dt className="text-gray-500">When</dt>
                  <dd>{formatSchedule(when.schedule.startsAt, when.schedule.endsAt)}</dd>
                </>
              )}
              {when.schedule.venue && (
                <>
                  <dt className="text-gray-500">Where</dt>
                  <dd>{when.schedule.venue}</dd>
                </>
              )}
              <dt className="text-gray-500">Registration</dt>
              <dd>
                until {formatDateTime(fromLocalInput(deadline))}
                {limit ? `, max ${limit}` : ""}
              </dd>
            </dl>
          </div>
        )}

        <div className="flex justify-between mt-6 pt-4 border-t border-gray-100">
          <Button variant="secondary" disabled={step === 0} onClick={() => setStep(step - 1)}>
            ← Back
          </Button>
          {step < 4 ? (
            <Button disabled={!canNext} onClick={() => setStep(step + 1)}>
              Next →
            </Button>
          ) : (
            <Button disabled={busy} onClick={() => void create()}>
              {busy ? "Creating…" : "🏆 Create tournament"}
            </Button>
          )}
        </div>
        {step > 0 && problems.length > 0 && step < 3 && (
          <ul className="text-sm text-red-600 mt-3 list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* ----------------------------------------------------------------- step 2 */

function WhoPlays({
  sport,
  config,
  patch,
  pickKind,
}: {
  sport: SportDef;
  config: TournamentConfig;
  patch: (p: Partial<TournamentConfig>) => void;
  pickKind: (k: ParticipantKind) => void;
}) {
  const rubbers = config.teamTie.mode === "rubbers" ? config.teamTie.rubbers : [];
  const setRubbers = (next: RubberKind[]) => patch({ teamTie: { mode: "rubbers", rubbers: next } });
  const singles = rubbers.filter((r) => r === "singles").length;
  const doubles = rubbers.length - singles;
  const matchingPreset = sport.teamPresets?.find((p) => p.rubbers.join() === rubbers.join());
  return (
    <div>
      <h2 className="text-lg font-semibold mb-3">Who plays?</h2>
      <div className="grid sm:grid-cols-3 gap-3" role="radiogroup" aria-label="Participants">
        {sport.participantKinds.map((k) => (
          <Choice key={k} selected={config.kind === k} onClick={() => pickKind(k)} emoji={KIND_INFO[k].emoji} title={KIND_INFO[k].title} description={KIND_INFO[k].blurb} />
        ))}
      </div>

      {config.kind === "team" && (
        <div className="mt-6 grid gap-5">
          <Field label={config.teamTie.mode === "boards" ? "Squad size (4 play, the rest are reserves)" : "Largest team (max players)"} htmlFor="team-size">
            <div className="flex items-center gap-3">
              <input
                id="team-size"
                type="range"
                min={config.teamTie.mode === "boards" ? config.teamTie.boards : 2}
                max={sport.teamSize.max}
                value={config.teamSize}
                onChange={(e) => patch({ teamSize: Number(e.target.value) })}
              />
              <span className="font-semibold tabular w-8 text-right">{config.teamSize}</span>
            </div>
          </Field>

          {config.teamTie.mode === "rubbers" && (
            <div>
              <h3 className="font-semibold mb-1">Team tie format</h3>
              <p className="text-sm text-gray-600 mb-3">A tie is a set of singles and doubles matches (rubbers). The first team to win more than half takes the tie, Davis Cup style.</p>
              {sport.teamPresets && (
                <div className="grid sm:grid-cols-3 gap-3 mb-4" role="radiogroup" aria-label="Preset">
                  {sport.teamPresets.map((p) => (
                    <Choice key={p.id} selected={matchingPreset?.id === p.id} onClick={() => setRubbers(p.rubbers)} title={p.name} description={p.description} />
                  ))}
                </div>
              )}
              <div className="rounded-xl bg-gray-50 p-4">
                <p className="text-sm font-medium mb-2">Customise (up to 5 rubbers)</p>
                <div className="flex flex-wrap gap-2 mb-3" aria-label="Rubber order">
                  {rubbers.map((r, i) => (
                    <span key={i} className={cx("inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm", r === "singles" ? "bg-emerald-100 text-emerald-800" : "bg-indigo-100 text-indigo-800")}>
                      {i + 1}. {r === "singles" ? "Singles" : "Doubles"}
                      <button type="button" aria-label={`Remove rubber ${i + 1}`} disabled={rubbers.length <= 1} onClick={() => setRubbers(rubbers.filter((_, j) => j !== i))} className="ml-1 opacity-60 hover:opacity-100">
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={rubbers.length >= 5} onClick={() => setRubbers([...rubbers, "singles"])}>
                    ＋ Singles
                  </Button>
                  <Button size="sm" variant="secondary" disabled={rubbers.length >= 5} onClick={() => setRubbers([...rubbers, "doubles"])}>
                    ＋ Doubles
                  </Button>
                </div>
                <p className="text-sm text-gray-600 mt-3">
                  {singles} singles + {doubles} doubles · first to {Math.floor(rubbers.length / 2) + 1} wins the tie
                </p>
              </div>
            </div>
          )}

          {config.teamTie.mode === "boards" && (
            <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-700">
              <h3 className="font-semibold mb-1">{config.teamTie.boards}-board team matches</h3>
              <p>
                Like the Olympiad and the World Cup team events: one game on each board, colours alternate down the line (if Team A has White on board 1, it has Black on board 2, White on board 3, and so on). Most board points wins the match; a win is worth {config.points.win} match points and a draw {config.points.draw}.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- step 3 */

function FormatStep({ sport, config, patch }: { sport: SportDef; config: TournamentConfig; patch: (p: Partial<TournamentConfig>) => void }) {
  const sets = config.scoring.sets;
  return (
    <div>
      <h2 className="text-lg font-semibold mb-3">Tournament format</h2>
      <div className="grid sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Format">
        {sport.formats.map((f: FormatKind) => (
          <Choice key={f} selected={config.format === f} onClick={() => patch({ format: f })} emoji={FORMAT_INFO[f].emoji} title={FORMAT_INFO[f].name} description={FORMAT_INFO[f].blurb} badge={f === "swiss" && sport.id === "chess" ? <Badge tone="green">Standard</Badge> : undefined} />
        ))}
      </div>

      <div className="mt-6 grid gap-5">
        {config.format === "league" && (
          <>
            <Field label="How many times does everyone play everyone?">
              <Segmented
                label="Rounds"
                value={config.legs}
                onChange={(legs) => patch({ legs })}
                options={[1, 2, 3, 4].map((n) => ({ value: n, label: n === 1 ? "Once" : n === 2 ? "Twice (home & away)" : `${n} times` }))}
              />
            </Field>
            <Field label="When the league is over…" hint="You can still change your mind when the last match is scored.">
              <div className="grid sm:grid-cols-2 gap-3" role="radiogroup" aria-label="After the league">
                <Choice selected={config.afterLeague.mode === "champion"} onClick={() => patch({ afterLeague: { ...config.afterLeague, mode: "champion" } })} title="Table leader wins" description="No playoffs." />
                <Choice selected={config.afterLeague.mode === "extra_round"} onClick={() => patch({ afterLeague: { ...config.afterLeague, mode: "extra_round" } })} title="One more round" description="Another full round robin, then decide." />
                <Choice selected={config.afterLeague.mode === "knockout"} onClick={() => patch({ afterLeague: { ...config.afterLeague, mode: "knockout" } })} title="Advance to knockouts" description="Top teams play semi-finals and a final (or a final only)." />
                <Choice selected={config.afterLeague.mode === "ask"} onClick={() => patch({ afterLeague: { ...config.afterLeague, mode: "ask" } })} title="Decide later" description="Choose once the league has finished." />
              </div>
              {(config.afterLeague.mode === "knockout" || config.afterLeague.mode === "ask") && (
                <div className="mt-3 flex items-center gap-3 text-sm">
                  <span>Teams that advance:</span>
                  <Segmented
                    label="Qualifiers"
                    value={config.afterLeague.qualifiers}
                    onChange={(qualifiers) => patch({ afterLeague: { ...config.afterLeague, qualifiers } })}
                    options={[
                      { value: 2, label: "2 · final" },
                      { value: 4, label: "4 · semi-finals" },
                      { value: 8, label: "8 · quarter-finals" },
                    ]}
                  />
                </div>
              )}
            </Field>
          </>
        )}

        {config.format === "groups_knockout" && (
          <div className="grid sm:grid-cols-3 gap-4">
            <Field label="Groups" htmlFor="g-count">
              <input id="g-count" type="number" min={2} max={8} value={config.groups.count} onChange={(e) => patch({ groups: { ...config.groups, count: Number(e.target.value) } })} />
            </Field>
            <Field label="Matches per pairing" htmlFor="g-legs">
              <select id="g-legs" value={config.groups.legs} onChange={(e) => patch({ groups: { ...config.groups, legs: Number(e.target.value) } })}>
                <option value={1}>Once</option>
                <option value={2}>Twice</option>
              </select>
            </Field>
            <Field label="Advance per group" htmlFor="g-adv">
              <input id="g-adv" type="number" min={1} max={4} value={config.groups.advance} onChange={(e) => patch({ groups: { ...config.groups, advance: Number(e.target.value) } })} />
            </Field>
          </div>
        )}

        {config.format === "swiss" && (
          <Field label="Number of rounds" htmlFor="sw-rounds" hint="Around log₂(players) rounds finds a clear winner; 5-9 is typical for open events. It's capped at players − 1 when the draw is made.">
            <input id="sw-rounds" type="number" min={2} max={15} value={config.swissRounds || 5} onChange={(e) => patch({ swissRounds: Number(e.target.value) })} className="max-w-32!" />
          </Field>
        )}

        {(config.format === "knockout" || config.format === "groups_knockout" || config.format === "league") && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={config.thirdPlace} onChange={(e) => patch({ thirdPlace: e.target.checked })} />
            Play a third-place match (when there is a knockout stage)
          </label>
        )}

        <Field label="Seeding" hint="Seeds decide who meets whom: the strongest are kept apart until late rounds.">
          <Segmented
            label="Seeding"
            value={config.seeding}
            onChange={(seeding) => patch({ seeding })}
            options={[
              { value: "rating", label: "By self-rating" },
              { value: "manual", label: "Manual seeds" },
              { value: "none", label: "Random draw" },
            ]}
          />
        </Field>

        <details className="rounded-xl bg-gray-50 p-4">
          <summary className="cursor-pointer font-medium text-sm">Match rules and points (optional)</summary>
          <div className="mt-3 grid gap-4">
            {sets && (
              <div className="grid grid-cols-3 gap-3">
                <Field label="Best of" htmlFor="m-bo">
                  <select id="m-bo" value={sets.bestOf} onChange={(e) => patch({ scoring: { ...config.scoring, sets: { ...sets, bestOf: Number(e.target.value) } } })}>
                    {[1, 3, 5, 7].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Points to win a game" htmlFor="m-ptw">
                  <input id="m-ptw" type="number" min={1} value={sets.pointsToWin} onChange={(e) => patch({ scoring: { ...config.scoring, sets: { ...sets, pointsToWin: Number(e.target.value) } } })} />
                </Field>
                <Field label="Win by" htmlFor="m-wb">
                  <input id="m-wb" type="number" min={1} max={3} value={sets.winBy} onChange={(e) => patch({ scoring: { ...config.scoring, sets: { ...sets, winBy: Number(e.target.value) } } })} />
                </Field>
              </div>
            )}
            <div className="grid grid-cols-3 gap-3 max-w-md">
              {(["win", "draw", "loss"] as const).map((k) => (
                <Field key={k} label={`Points for a ${k}`} htmlFor={`pt-${k}`}>
                  <input id={`pt-${k}`} type="number" min={0} step={0.5} value={config.points[k]} onChange={(e) => patch({ points: { ...config.points, [k]: Number(e.target.value) } })} />
                </Field>
              ))}
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
