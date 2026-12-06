import { useState } from "react";
import { Button, Card, Field, Segmented } from "../../components/ui.tsx";
import type { FormatKind, ParticipantKind, ScoringKind, SportDef } from "../../engine/types.ts";
import { FORMAT_INFO } from "../../engine/config.ts";
import { href, navigate } from "../../state/route.ts";
import { session, useUser } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";

const EMOJI = ["🎮", "🎯", "🏐", "🎳", "🥏", "🏑", "🥊", "🧗", "🎱", "🤾", "🏓", "♟️"];

export function CustomSportPage() {
  const user = useUser();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🎮");
  const [description, setDescription] = useState("");
  const [rules, setRules] = useState("");
  const [kinds, setKinds] = useState<ParticipantKind[]>(["single", "team"]);
  const [maxTeam, setMaxTeam] = useState(6);
  const [scoring, setScoring] = useState<ScoringKind>("score");
  const [allowDraw, setAllowDraw] = useState(false);
  const [unit, setUnit] = useState("points");
  const [bestOf, setBestOf] = useState(3);
  const [pointsToWin, setPointsToWin] = useState(15);
  const [winBy, setWinBy] = useState(1);
  const [points, setPoints] = useState({ win: 3, draw: 1, loss: 0 });
  const [formats, setFormats] = useState<FormatKind[]>(["league", "knockout", "groups_knockout"]);
  const [tiebreak, setTiebreak] = useState("Sudden death");
  const [busy, setBusy] = useState(false);

  if (!user) {
    return (
      <Card className="max-w-md mx-auto text-center">
        <div className="text-4xl mb-2">🔐</div>
        <p className="mb-3">Sign in to create your own game.</p>
        <a href={href("/signin?next=/sports/new")}>Sign in</a>
      </Card>
    );
  }

  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

  const submit = async () => {
    setBusy(true);
    try {
      const sport: Omit<SportDef, "builtin" | "createdBy"> = {
        id: "",
        name,
        emoji: emoji.trim() || "🎮",
        tagline: `Your own game, your own rules.`,
        description: description.trim() || `${name}: a custom game.`,
        participantKinds: kinds,
        teamSize: { min: 2, max: Math.max(2, maxTeam), default: Math.min(Math.max(2, maxTeam), 5) },
        teamMode: scoring === "sets" && kinds.includes("team") ? "rubbers" : "direct",
        formats,
        scoring: {
          kind: scoring,
          allowDraw: scoring === "sets" ? false : allowDraw,
          unit: scoring === "sets" ? "games" : scoring === "outcome" ? "points" : unit.trim() || "points",
          sets: scoring === "sets" ? { bestOf, pointsToWin, winBy, strict: true } : undefined,
        },
        points: scoring === "sets" ? { win: points.win, draw: 0, loss: points.loss } : points,
        knockoutTiebreak: tiebreak.trim() || "Sudden death",
        ratingLabel: `${name} skill`,
        skills: [],
        specializations: [],
        teamPresets:
          scoring === "sets" && kinds.includes("team")
            ? [{ id: "classic", name: "Classic 2+1", description: "2 singles + 1 doubles", rubbers: ["singles", "singles", "doubles"] }]
            : undefined,
        rules: [
          {
            title: "Rules",
            items: rules
              .split("\n")
              .map((l) => l.trim())
              .filter(Boolean),
          },
        ],
      };
      if (sport.rules[0].items.length === 0) sport.rules = [{ title: "Rules", items: ["The organiser sets the rules for this game."] }];
      const created = await session.createSport(sport);
      toast("success", `${created.name} is ready. Create a tournament!`);
      navigate(`/sports/${created.id}`);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  };

  const valid = name.trim().length > 0 && kinds.length > 0 && formats.length > 0;

  return (
    <div className="max-w-2xl mx-auto grid gap-5">
      <a href={href("/sports")} className="text-sm">
        ← All sports
      </a>
      <div>
        <h1 className="text-3xl font-extrabold text-slate-800">Create a custom game</h1>
        <p className="text-gray-600">Tell Matchday how your game is scored and it will run leagues, knockouts and more for it.</p>
      </div>

      <Card>
        <Field label="Game name" htmlFor="cs-name">
          <input id="cs-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pickleball" maxLength={40} />
        </Field>
        <Field label="Icon">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Icon">
            {EMOJI.map((e) => (
              <button type="button" key={e} role="radio" aria-checked={emoji === e} onClick={() => setEmoji(e)} className={`text-2xl rounded-xl p-2 border ${emoji === e ? "border-emerald-500 bg-emerald-50" : "border-gray-200 bg-white"}`}>
                {e}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Short description (optional)" htmlFor="cs-desc">
          <input id="cs-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
        </Field>
      </Card>

      <Card>
        <h2 className="font-semibold mb-3">Who plays?</h2>
        <div className="flex flex-wrap gap-4 mb-3">
          {(["single", "double", "team"] as const).map((k) => (
            <label key={k} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={kinds.includes(k)} onChange={() => setKinds(toggle(kinds, k))} />
              {k === "single" ? "Singles" : k === "double" ? "Doubles" : "Teams"}
            </label>
          ))}
        </div>
        {kinds.includes("team") && (
          <Field label="Largest team" htmlFor="cs-team">
            <input id="cs-team" type="number" min={2} max={20} value={maxTeam} onChange={(e) => setMaxTeam(Number(e.target.value))} />
          </Field>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold mb-3">How is a match scored?</h2>
        <Segmented
          label="Scoring type"
          value={scoring}
          onChange={setScoring}
          options={[
            { value: "score", label: "Total score (goals, points)" },
            { value: "sets", label: "Games or sets" },
            { value: "outcome", label: "Win / draw / loss" },
          ]}
        />
        <div className="mt-4">
          {scoring === "score" && (
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="What is counted?" htmlFor="cs-unit">
                <input id="cs-unit" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="goals, runs, points…" />
              </Field>
              <label className="flex items-center gap-2 text-sm mt-6">
                <input type="checkbox" checked={allowDraw} onChange={(e) => setAllowDraw(e.target.checked)} />
                A level score is a draw (in leagues)
              </label>
            </div>
          )}
          {scoring === "sets" && (
            <div className="grid grid-cols-3 gap-3">
              <Field label="Best of" htmlFor="cs-bo">
                <select id="cs-bo" value={bestOf} onChange={(e) => setBestOf(Number(e.target.value))}>
                  {[1, 3, 5, 7].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </Field>
              <Field label="Points to win a game" htmlFor="cs-ptw">
                <input id="cs-ptw" type="number" min={1} value={pointsToWin} onChange={(e) => setPointsToWin(Number(e.target.value))} />
              </Field>
              <Field label="Win by" htmlFor="cs-wb">
                <input id="cs-wb" type="number" min={1} max={3} value={winBy} onChange={(e) => setWinBy(Number(e.target.value))} />
              </Field>
            </div>
          )}
          {scoring === "outcome" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allowDraw} onChange={(e) => setAllowDraw(e.target.checked)} />
              Draws are possible
            </label>
          )}
        </div>
        <h3 className="font-medium mt-4 mb-2 text-sm">League points</h3>
        <div className="grid grid-cols-3 gap-3 max-w-sm">
          {(["win", "draw", "loss"] as const).map((k) => (
            <Field key={k} label={k[0].toUpperCase() + k.slice(1)} htmlFor={`cs-p-${k}`}>
              <input id={`cs-p-${k}`} type="number" min={0} step={0.5} value={points[k]} onChange={(e) => setPoints({ ...points, [k]: Number(e.target.value) })} />
            </Field>
          ))}
        </div>
        <Field label="When a knockout match is level, it's settled by" htmlFor="cs-tb">
          <input id="cs-tb" value={tiebreak} onChange={(e) => setTiebreak(e.target.value)} />
        </Field>
      </Card>

      <Card>
        <h2 className="font-semibold mb-3">Tournament formats</h2>
        <div className="flex flex-wrap gap-4">
          {(Object.keys(FORMAT_INFO) as FormatKind[]).map((f) => (
            <label key={f} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={formats.includes(f)} onChange={() => setFormats(toggle(formats, f))} />
              {FORMAT_INFO[f].name}
            </label>
          ))}
        </div>
      </Card>

      <Card>
        <Field label="Rules (one per line)" htmlFor="cs-rules" hint="Shown to players on the game page and in every tournament's Rules tab.">
          <textarea id="cs-rules" rows={5} value={rules} onChange={(e) => setRules(e.target.value)} placeholder={"Each team has 6 players\nA match lasts 20 minutes\n…"} />
        </Field>
      </Card>

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => navigate("/sports")}>
          Cancel
        </Button>
        <Button disabled={!valid || busy} onClick={() => void submit()}>
          {busy ? "Creating…" : "Create game"}
        </Button>
      </div>
    </div>
  );
}
