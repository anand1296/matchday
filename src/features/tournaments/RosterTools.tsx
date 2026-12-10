import { useEffect, useState } from "react";
import { Badge, Button, Card, Field, SectionTitle } from "../../components/ui.tsx";
import type { BalanceReport, TeamReport } from "../../engine/balance.ts";
import type { Player, SportDef } from "../../engine/types.ts";
import type { Candidate } from "../../platform/types.ts";
import { getApi } from "../../state/session.ts";
import { toastError } from "../../state/toast.ts";

/** "Wicket-keeper", or null for no / unknown role. */
function roleName(sport: SportDef, role: string | null | undefined): string | null {
  return sport.specializations.find((s) => s.id === role)?.name ?? null;
}

/** The small grey details after a player's name: @username · role · rating. */
export function PlayerDetails({ sport, player }: { sport: SportDef; player: Pick<Player, "username" | "rating" | "specialization" | "skills"> }) {
  const role = roleName(sport, player.specialization);
  const skills = sport.skills.length && player.skills ? sport.skills.map((s) => `${s.name.slice(0, 3)} ${player.skills![s.id]}`).join(" / ") : null;
  return (
    <>
      {player.username && <span className="text-gray-400"> @{player.username}</span>}
      {role && <span className="text-gray-500"> · {role}</span>}
      {player.rating != null && <span className="text-gray-500"> · {player.rating}/10</span>}
      {skills && <span className="text-gray-400"> ({skills})</span>}
    </>
  );
}

/** Search registered people and add several at once, linked to their accounts. */
export function AddRegisteredPlayers({ tournamentId, sport, busy, onAdd, bare = false }: { tournamentId: string; sport: SportDef; busy: boolean; onAdd: (userIds: string[]) => Promise<boolean>; bare?: boolean }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[] | null>(null);
  const [picked, setPicked] = useState<Map<string, Candidate>>(new Map());
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      getApi()
        .listCandidates(tournamentId, query)
        .then((list) => live && setResults(list))
        .catch((error) => live && toastError(error));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [tournamentId, query, reload]);

  const toggle = (c: Candidate) =>
    setPicked((current) => {
      const next = new Map(current);
      if (next.has(c.id)) next.delete(c.id);
      else next.set(c.id, c);
      return next;
    });

  const add = async () => {
    if (await onAdd([...picked.keys()])) {
      setPicked(new Map());
      setReload((n) => n + 1);
    }
  };

  const body = (
    <div data-testid="add-registered">
      {!bare && <SectionTitle aside={picked.size > 0 ? <Badge tone="indigo">{picked.size} selected</Badge> : undefined}>Add registered players</SectionTitle>}
      <p className="text-xs text-gray-500 mb-3">
        People with a Matchday account. They're linked to their account{sport.specializations.length ? ", and their role and ratings come with them" : " and their rating comes with them"}.
      </p>
      <Field label="Search by name or username" htmlFor="candidate-search">
        <input id="candidate-search" type="search" autoComplete="off" value={query} maxLength={40} onChange={(e) => setQuery(e.target.value)} placeholder="Start typing a name…" />
      </Field>
      {results === null ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : results.length === 0 ? (
        <p className="text-sm text-gray-500">{query ? "Nobody matches that. They may already be in this tournament." : "Everyone registered is already in this tournament."}</p>
      ) : (
        <ul className="grid gap-1 max-h-72 overflow-y-auto -mx-1 px-1" aria-label="Registered people">
          {results.map((c) => (
            <li key={c.id}>
              <label className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-gray-50 cursor-pointer">
                <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c)} aria-label={`Select ${c.name}`} />
                <span className="min-w-0">
                  <span className="font-medium text-slate-800">{c.name}</span>
                  <PlayerDetails sport={sport} player={c} />
                  {c.rating == null && <span className="text-amber-700"> · not rated for {sport.name.toLowerCase()}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button disabled={busy || picked.size === 0} onClick={() => void add()}>
          Add {picked.size || ""} {picked.size === 1 ? "player" : "players"}
        </Button>
        {picked.size > 0 && (
          <Button variant="ghost" onClick={() => setPicked(new Map())}>
            Clear selection
          </Button>
        )}
      </div>
    </div>
  );
  return bare ? body : <Card>{body}</Card>;
}

export interface GuestInput {
  name: string;
  rating: number | null;
  specialization: string | null;
  skills: Record<string, number> | null;
}

/** Add someone without an account. Sports with roles and skills (cricket) ask for those too. */
export function AddGuest({ sport, busy, onAdd, bare = false }: { sport: SportDef; busy: boolean; onAdd: (guest: GuestInput) => Promise<void>; bare?: boolean }) {
  const [name, setName] = useState("");
  const [rating, setRating] = useState("");
  const [role, setRole] = useState("");
  const [skills, setSkills] = useState<Record<string, string>>({});
  const skilled = sport.skills.length > 0;
  const clamp = (v: string) => Math.min(10, Math.max(1, Math.round(Number(v))));
  const filledSkills = sport.skills.filter((s) => skills[s.id]);
  const skillsProblem = skilled && filledSkills.length > 0 && filledSkills.length < sport.skills.length ? `Rate all of ${sport.skills.map((s) => s.name.toLowerCase()).join(" and ")}, or none.` : null;

  const submit = async () => {
    if (!name.trim() || skillsProblem) return;
    await onAdd({
      name: name.trim(),
      rating: !skilled && rating !== "" ? clamp(rating) : null,
      specialization: role || null,
      skills: skilled && filledSkills.length ? Object.fromEntries(sport.skills.map((s) => [s.id, clamp(skills[s.id])])) : null,
    });
    setName("");
    setRating("");
    setRole("");
    setSkills({});
  };

  const body = (
    <div>
      {!bare && <SectionTitle>Add a player without an account</SectionTitle>}
      <p className="text-xs text-gray-500 mb-3">For people who won't sign up. Only what you type here is stored.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Name" htmlFor="guest-name">
          <input id="guest-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void submit()} />
        </Field>
        {sport.specializations.length > 0 && (
          <Field label="Role (optional)" htmlFor="guest-role">
            <select id="guest-role" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="">Not sure</option>
              {sport.specializations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {skilled ? (
          sport.skills.map((s) => (
            <Field key={s.id} label={`${s.name} 1–10`} htmlFor={`guest-skill-${s.id}`}>
              <input id={`guest-skill-${s.id}`} type="number" min={1} max={10} className="w-24!" value={skills[s.id] ?? ""} onChange={(e) => setSkills((cur) => ({ ...cur, [s.id]: e.target.value }))} />
            </Field>
          ))
        ) : (
          <Field label="Rating 1–10 (optional)" htmlFor="guest-rating">
            <input id="guest-rating" type="number" min={1} max={10} value={rating} onChange={(e) => setRating(e.target.value)} />
          </Field>
        )}
        <div className="mb-4">
          <Button disabled={busy || !name.trim() || !!skillsProblem} onClick={() => void submit()}>
            Add
          </Button>
        </div>
      </div>
      {skillsProblem && (
        <p className="text-xs text-amber-700 -mt-2" role="alert">
          {skillsProblem}
        </p>
      )}
    </div>
  );
  return bare ? body : <Card>{body}</Card>;
}

const VERDICT = {
  even: { tone: "green", text: "Evenly matched" },
  close: { tone: "amber", text: "Fairly close" },
  uneven: { tone: "red", text: "Uneven" },
} as const;

/** The badge above the teams: how far apart the strongest and weakest team are. */
export function BalanceBadge({ report }: { report: BalanceReport }) {
  const v = VERDICT[report.verdict];
  return (
    <span data-testid="balance-verdict" title="Gap between the strongest and weakest team's average rating">
      <Badge tone={v.tone}>
        {v.text} · averages within {report.averageGap}
      </Badge>
    </span>
  );
}

/** One team's line: average rating, role mix and per-skill averages. */
export function TeamSummary({ sport, report }: { sport: SportDef; report: TeamReport }) {
  if (report.size === 0) return null;
  const roles = report.roles.filter((r) => r.count > 0).map((r) => `${r.count} ${roleName(sport, r.role)}${r.count > 1 ? "s" : ""}`);
  const skills = report.skills.map((s) => `${sport.skills.find((x) => x.id === s.skill)?.name ?? s.skill} ${s.average}`);
  return (
    <p className="text-xs text-gray-500 mb-2" data-testid="team-summary">
      Avg {report.average}
      {skills.length > 0 && ` · ${skills.join(" · ")}`}
      {roles.length > 0 && ` · ${roles.join(", ")}`}
    </p>
  );
}
