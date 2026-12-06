import { useState } from "react";
import { Badge, Button, Card, EmptyState, Field, SectionTitle } from "../../components/ui.tsx";
import { drawReadiness, generateDraw, maxPlayersPerEntry } from "../../engine/lifecycle.ts";
import { autoBalance, entryFor, movePlayer, removePlayer, unassignedPlayers } from "../../engine/roster.ts";
import type { Entry, Player } from "../../engine/types.ts";
import { rngFromString } from "../../engine/util.ts";
import { uid } from "../../lib/ids.ts";
import { getApi } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";
import { useTournamentCtx } from "./context.tsx";

export function PlayersTab() {
  const { t, sport, setView, playerName } = useTournamentCtx();
  const admin = t.viewer.isAdmin;
  const editable = admin && t.status === "registration";
  const kind = t.config.kind;
  const [busy, setBusy] = useState(false);
  const [guest, setGuest] = useState("");
  const [guestRating, setGuestRating] = useState("");
  const [teamCount, setTeamCount] = useState("");
  const pool = unassignedPlayers(t.players, t.entries);
  const problems = drawReadiness(t.config, t.entries, t.players);
  const noun = kind === "double" ? "pair" : "team";
  const cap = maxPlayersPerEntry(t.config);

  const save = async (players: Player[], entries: Entry[], message?: string) => {
    setBusy(true);
    try {
      setView(await getApi().saveRoster(t.id, { players, entries }));
      if (message) toast("success", message);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  };

  const addGuest = async () => {
    const name = guest.trim();
    if (!name) return;
    const rating = guestRating === "" ? null : Math.min(10, Math.max(1, Number(guestRating)));
    const player: Player = { id: uid("p"), userId: null, username: null, name, rating, joinedAt: new Date().toISOString() };
    const players = [...t.players, player];
    // Singles: a player is their own entry straight away.
    const entries = kind === "single" ? [...t.entries, entryFor(t.config, uid("e"), [player])] : t.entries;
    await save(players, entries, `${name} added`);
    setGuest("");
    setGuestRating("");
  };

  const move = (playerId: string, to: string) => {
    const out = movePlayer(t.config, t.entries, playerId, to || null);
    if (out.error) return toastError(new Error(out.error));
    const entries = kind === "double" ? out.entries.map((e) => ({ ...e, name: e.playerIds.map(playerName).join(" / ") })) : out.entries;
    void save(t.players, entries);
  };

  const rename = (entry: Entry, name: string) => {
    if (!name.trim() || name === entry.name) return;
    void save(t.players, t.entries.map((e) => (e.id === entry.id ? { ...e, name: name.trim() } : e)));
  };

  const setSeed = (entry: Entry, value: string) => {
    const seed = value === "" ? null : Math.max(1, Math.floor(Number(value)));
    void save(t.players, t.entries.map((e) => (e.id === entry.id ? { ...e, seed } : e)));
  };

  const balance = () => {
    const count = teamCount ? Number(teamCount) : undefined;
    const entries = autoBalance(t.config, t.players, t.entries, rngFromString(`${t.id}:${t.players.length}:${Date.now()}`), () => uid("e"), count);
    void save(t.players, entries, kind === "double" ? "Pairs balanced" : "Players placed");
  };

  const draw = async () => {
    setBusy(true);
    try {
      const out = generateDraw(t.config, t.entries, t.players, `${t.id}:${t.players.length}:${t.entries.length}`);
      setView(await getApi().startDraw(t.id, { entries: out.entries, matches: out.matches }));
      toast("success", "Draw made. Fixtures are live!");
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  };

  const entryList = (
    <div className="grid gap-3">
      {t.entries.map((e) => (
        <div key={e.id} className="rounded-xl border border-gray-200 p-3" data-testid="entry">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            {editable && kind === "team" ? (
              <input aria-label={`Name of ${e.name}`} defaultValue={e.name} onBlur={(ev) => rename(e, ev.target.value)} className="max-w-56! font-semibold" />
            ) : (
              <span className="font-semibold text-slate-800">{e.name}</span>
            )}
            {kind !== "single" && <Badge>{e.playerIds.length}/{cap}</Badge>}
            {e.group && <Badge tone="indigo">Group {e.group}</Badge>}
            {e.seed !== null && !editable && <Badge tone="amber">Seed {e.seed}</Badge>}
            {editable && t.config.seeding === "manual" && (
              <label className="text-xs text-gray-500 flex items-center gap-1 ml-auto">
                Seed
                <input type="number" min={1} defaultValue={e.seed ?? ""} onBlur={(ev) => setSeed(e, ev.target.value)} className="w-16! py-1!" />
              </label>
            )}
          </div>
          {kind !== "single" && (
            <ul className="grid gap-1">
              {e.playerIds.map((pid) => {
                const p = t.players.find((x) => x.id === pid);
                return (
                  <li key={pid} className="flex items-center justify-between gap-2 text-sm">
                    <span>{p?.name}{p?.username && <span className="text-gray-400"> @{p.username}</span>}{p?.rating != null && <span className="text-gray-500"> · {p.rating}/10</span>}</span>
                    {editable && (
                      <span className="flex gap-1">
                        <select aria-label={`Move ${p?.name}`} value="" onChange={(ev) => move(pid, ev.target.value)} className="max-w-32! py-1! text-xs!">
                          <option value="">Move…</option>
                          <option value="">Unassign</option>
                          {t.entries.filter((x) => x.id !== e.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                        <Button size="sm" variant="ghost" onClick={() => void save(...rosterWithout(pid))}>✕</Button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {kind === "single" && editable && (
            <Button size="sm" variant="ghost" onClick={() => void save(...rosterWithout(e.playerIds[0]))}>Remove</Button>
          )}
          {kind === "single" && (() => {
            const p = t.players.find((x) => x.id === e.playerIds[0]);
            return p?.rating != null ? <span className="text-xs text-gray-500">Rating {p.rating}/10{p.username ? ` · @${p.username}` : ""}</span> : p?.username ? <span className="text-xs text-gray-500">@{p.username}</span> : null;
          })()}
          {editable && kind === "team" && e.playerIds.length === 0 && (
            <Button size="sm" variant="ghost" onClick={() => void save(t.players, t.entries.filter((x) => x.id !== e.id))}>Delete empty team</Button>
          )}
        </div>
      ))}
    </div>
  );

  function rosterWithout(pid: string): [Player[], Entry[], string] {
    const out = removePlayer(t.config, t.players, t.entries, pid);
    return [out.players, out.entries, `${playerName(pid)} removed`];
  }

  return (
    <div className="grid gap-5">
      {editable && (
        <Card>
          <SectionTitle>Add a player</SectionTitle>
          <p className="text-xs text-gray-500 mb-3">For people without an account. Only a name{sport.ratingLabel ? ` and an optional ${sport.ratingLabel.toLowerCase()}` : ""} is stored.</p>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Name" htmlFor="guest-name"><input id="guest-name" value={guest} maxLength={60} onChange={(e) => setGuest(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void addGuest()} /></Field>
            <Field label="Rating 1–10 (optional)" htmlFor="guest-rating"><input id="guest-rating" type="number" min={1} max={10} value={guestRating} onChange={(e) => setGuestRating(e.target.value)} /></Field>
            <div className="mb-4"><Button disabled={busy || !guest.trim()} onClick={() => void addGuest()}>Add</Button></div>
          </div>
        </Card>
      )}

      {pool.length > 0 && (
        <Card className="bg-amber-50/60 border-amber-100">
          <SectionTitle aside={<Badge tone="amber">{pool.length} waiting</Badge>}>Not in a {noun} yet</SectionTitle>
          <ul className="grid gap-2">
            {pool.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid="pool-player">
                <span>{p.name}{p.rating != null && <span className="text-gray-500"> · {p.rating}/10</span>}</span>
                {editable && (
                  <span className="flex gap-1">
                    <select aria-label={`Place ${p.name}`} value="" onChange={(ev) => move(p.id, ev.target.value)} className="max-w-40! py-1! text-xs!">
                      <option value="">Place in…</option>
                      {t.entries.filter((e) => e.playerIds.length < cap).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                    <Button size="sm" variant="ghost" onClick={() => void save(...rosterWithout(p.id))}>✕</Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {editable && kind !== "single" && (
        <Card>
          <SectionTitle>Build {kind === "double" ? "pairs" : "teams"}</SectionTitle>
          <div className="flex flex-wrap items-end gap-3">
            {kind === "team" && (
              <Field label="Number of teams (optional)" htmlFor="team-count">
                <input id="team-count" type="number" min={1} value={teamCount} onChange={(e) => setTeamCount(e.target.value)} placeholder="auto" />
              </Field>
            )}
            <div className="mb-4 flex gap-2">
              <Button variant="secondary" disabled={busy || pool.length === 0} onClick={balance}>⚖️ Auto-balance the waiting players</Button>
              {kind === "team" && <Button variant="secondary" disabled={busy} onClick={() => void save(t.players, [...t.entries, entryFor(t.config, uid("e"), [], `Team ${t.entries.length + 1}`)])}>＋ Empty team</Button>}
            </div>
          </div>
          <p className="text-xs text-gray-500">Balancing pairs the strongest with the weakest{kind === "team" ? " and spreads ratings evenly across teams" : ""}.</p>
        </Card>
      )}

      <Card>
        <SectionTitle aside={<Badge tone="indigo">{t.players.length} {t.players.length === 1 ? "player" : "players"}</Badge>}>
          {kind === "single" ? "Players" : kind === "double" ? "Pairs" : "Teams"}
        </SectionTitle>
        {t.entries.length === 0 ? (
          <EmptyState emoji="🙋" title="Nobody yet">{editable ? "Add players above, or share the link so people can join." : "Players will appear here as they join."}</EmptyState>
        ) : entryList}
      </Card>

      {editable && (
        <Card className="bg-indigo-50/70 border-indigo-100">
          <SectionTitle>Ready to draw?</SectionTitle>
          {problems.length > 0 ? (
            <ul className="text-sm text-indigo-900 list-disc pl-5 mb-3">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
          ) : (
            <p className="text-sm text-indigo-900 mb-3">Everything looks good. Drawing closes registration and creates the fixtures.</p>
          )}
          <Button disabled={busy || problems.length > 0} onClick={() => void draw()}>🎲 Close registration and draw</Button>
        </Card>
      )}
    </div>
  );
}
