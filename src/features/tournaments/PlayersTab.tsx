import { useMemo, useState } from "react";
import { Badge, Button, Card, EmptyState, Field, Modal, SectionTitle, Segmented } from "../../components/ui.tsx";
import { balanceReport } from "../../engine/balance.ts";
import { drawReadiness, maxPlayersPerEntry } from "../../engine/lifecycle.ts";
import { entryCapacityLeft, entryFor, movePlayer, rebalanceAll, removePlayer, unassignedPlayers } from "../../engine/roster.ts";
import type { Entry, Player } from "../../engine/types.ts";
import { rngFromString } from "../../engine/util.ts";
import { uid } from "../../lib/ids.ts";
import { getApi } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";
import { useTournamentCtx } from "./context.tsx";
import { AddGuest, AddRegisteredPlayers, BalanceBadge, PlayerDetails, TeamSummary, type GuestInput } from "./RosterTools.tsx";
import { useRosterActions } from "./useRosterActions.ts";

export function PlayersTab() {
  const { t, sport, setView, playerName } = useTournamentCtx();
  const admin = t.viewer.isAdmin;
  const editable = admin && t.status === "registration";
  const kind = t.config.kind;
  const { busy, setBusy, save, autoGroup, placeWaiting, draw, balanceOptions } = useRosterActions();
  const [teamCount, setTeamCount] = useState("");
  const [confirmRebalance, setConfirmRebalance] = useState(false);
  const [adding, setAdding] = useState<"registered" | "guest">("registered");
  const report = useMemo(() => {
    if (kind !== "team" || t.entries.length < 2) return null;
    const byId = new Map(t.players.map((p) => [p.id, p]));
    return balanceReport(t.entries.map((e) => e.playerIds.map((id) => byId.get(id)!).filter(Boolean)), balanceOptions);
  }, [kind, t.entries, t.players, balanceOptions]);
  const pool = unassignedPlayers(t.players, t.entries);
  const problems = drawReadiness(t.config, t.entries, t.players);
  const noun = kind === "double" ? "pair" : "team";
  const cap = maxPlayersPerEntry(t.config);

  const addGuest = async (guest: GuestInput) => {
    const player: Player = { id: uid("p"), userId: null, username: null, ...guest, joinedAt: new Date().toISOString() };
    const players = [...t.players, player];
    // Singles: a player is their own entry straight away.
    const entries = kind === "single" ? [...t.entries, entryFor(t.config, uid("e"), [player])] : t.entries;
    await save(players, entries, `${guest.name} added`);
  };

  const addRegistered = async (userIds: string[]) => {
    setBusy(true);
    try {
      setView(await getApi().addPlayers(t.id, userIds));
      toast("success", userIds.length === 1 ? "Player added" : `${userIds.length} players added`);
      return true;
    } catch (error) {
      toastError(error);
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Why `players` can't be split into `teams` teams of at most `cap`, or null. */
  const sizeProblem = (players: number, teams: number) =>
    kind === "team" && Math.ceil(players / teams) > cap ? `${players} players in ${teams} teams makes teams of ${Math.ceil(players / teams)}, but the limit is ${cap}. Use at least ${Math.ceil(players / cap)} teams.` : null;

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
    if (count !== undefined) {
      const problem = sizeProblem(pool.length, count);
      if (problem) return toastError(new Error(problem));
    }
    void autoGroup(count);
  };

  const rebalance = () => {
    setConfirmRebalance(false);
    const problem = sizeProblem(t.players.length, t.entries.length);
    if (problem) return toastError(new Error(problem));
    const entries = rebalanceAll(t.config, t.players, t.entries, rngFromString(`${t.id}:${Date.now()}`), balanceOptions);
    void save(t.players, entries, "Teams rebalanced");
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
          {report && <TeamSummary sport={sport} report={report.teams[t.entries.indexOf(e)]} />}
          {kind !== "single" && (
            <ul className="grid gap-1">
              {e.playerIds.map((pid) => {
                const p = t.players.find((x) => x.id === pid);
                return (
                  <li key={pid} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
                    <span>{p?.name}{p && <PlayerDetails sport={sport} player={p} />}</span>
                    {editable && (
                      <span className="flex gap-1 shrink-0 ml-auto">
                        <select aria-label={`Move ${p?.name}`} value="" onChange={(ev) => ev.target.value && move(pid, ev.target.value === "__waiting" ? "" : ev.target.value)} className="w-28! py-1! text-xs!">
                          <option value="">Move…</option>
                          <option value="__waiting">Back to waiting</option>
                          {t.entries.filter((x) => x.id !== e.id && entryCapacityLeft(t.config, x) > 0).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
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
            return p ? <span className="text-xs"><PlayerDetails sport={sport} player={p} /></span> : null;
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
          <SectionTitle>Add players</SectionTitle>
          <div className="mb-3">
            <Segmented
              label="Who are you adding?"
              value={adding}
              onChange={setAdding}
              options={[
                { value: "registered", label: "Has an account" },
                { value: "guest", label: "No account" },
              ]}
            />
          </div>
          {adding === "registered" ? <AddRegisteredPlayers bare tournamentId={t.id} sport={sport} busy={busy} onAdd={addRegistered} /> : <AddGuest bare sport={sport} busy={busy} onAdd={addGuest} />}
          <p className="text-xs text-gray-500 mt-3">Or tap Invite players at the top and people join themselves.</p>
        </Card>
      )}

      {pool.length > 0 && (
        <Card className="bg-amber-50/60 border-amber-100">
          <SectionTitle aside={<Badge tone="amber">{pool.length} waiting</Badge>}>Not in a {noun} yet</SectionTitle>
          <ul className="grid gap-2">
            {pool.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm" data-testid="pool-player">
                <span>{p.name}<PlayerDetails sport={sport} player={p} /></span>
                {editable && (
                  <span className="flex gap-1 shrink-0 ml-auto">
                    <select
                      aria-label={kind === "double" ? `Pair ${p.name} with` : `Place ${p.name}`}
                      value=""
                      onChange={(ev) => {
                        const v = ev.target.value;
                        if (!v) return;
                        void placeWaiting(p.id, v === "__new" ? null : v.startsWith("p:") ? { playerId: v.slice(2) } : { entryId: v.slice(2) });
                      }}
                      className="w-36! py-1! text-xs!"
                    >
                      <option value="">{kind === "double" ? "Pair with…" : "Place in…"}</option>
                      {kind === "double" && pool.length > 1 && (
                        <optgroup label="Waiting players">
                          {pool.filter((q) => q.id !== p.id).map((q) => <option key={q.id} value={`p:${q.id}`}>{q.name}</option>)}
                        </optgroup>
                      )}
                      {t.entries.some((e) => entryCapacityLeft(t.config, e) > 0) && (
                        <optgroup label={kind === "double" ? "Pairs with space" : "Teams with space"}>
                          {t.entries.filter((e) => entryCapacityLeft(t.config, e) > 0).map((e) => <option key={e.id} value={`e:${e.id}`}>{e.name}</option>)}
                        </optgroup>
                      )}
                      {kind === "team" && <option value="__new">＋ New team</option>}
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
                <input id="team-count" type="number" min={1} className="w-32!" value={teamCount} onChange={(e) => setTeamCount(e.target.value)} placeholder="auto" />
              </Field>
            )}
            <div className="mb-4 flex flex-wrap gap-2">
              <Button variant="secondary" disabled={busy || pool.length === 0 || (kind === "double" && pool.length < 2)} onClick={balance}>⚖️ {kind === "double" ? "Auto-pair" : "Auto-balance"} the waiting players</Button>
              {kind === "team" && t.entries.length >= 2 && (
                <Button variant="secondary" disabled={busy} onClick={() => setConfirmRebalance(true)}>🔀 Rebalance all teams</Button>
              )}
              {kind === "team" && <Button variant="secondary" disabled={busy} onClick={() => void save(t.players, [...t.entries, entryFor(t.config, uid("e"), [], `Team ${t.entries.length + 1}`)])}>＋ Empty team</Button>}
            </div>
          </div>
          <p className="text-xs text-gray-500">
            {kind === "double"
              ? "Auto-pair matches the strongest with the weakest so pairs are even. Or use “Pair with…” next to a waiting player to choose partners yourself."
              : sport.specializations.length
                ? `Balancing spreads each role (${sport.specializations.map((s) => s.name.toLowerCase()).join(", ")}) evenly first, then evens out ${sport.skills.length ? sport.skills.map((s) => s.name.toLowerCase()).join(" and ") : "ratings"} across teams. Rebalancing reshuffles everyone into the existing teams.`
                : "Balancing spreads ratings evenly across teams. Rebalancing reshuffles everyone into the existing teams."}
          </p>
        </Card>
      )}
      <Modal
        open={confirmRebalance}
        title="Rebalance all teams?"
        onClose={() => setConfirmRebalance(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmRebalance(false)}>Cancel</Button>
            <Button onClick={rebalance}>Rebalance</Button>
          </>
        }
      >
        <p className="text-sm text-gray-700">
          Everyone, including the waiting players, is reshuffled across your {t.entries.length} teams for the fairest split. Team names stay; any moves you made by hand are replaced.
        </p>
      </Modal>

      <Card>
        <SectionTitle
          aside={
            <span className="flex flex-wrap gap-2 justify-end">
              {report && <BalanceBadge report={report} />}
              <Badge tone="indigo">{t.players.length} {t.players.length === 1 ? "player" : "players"}</Badge>
            </span>
          }
        >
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
          <Button disabled={busy || problems.length > 0} onClick={() => void draw()} data-testid="draw-button">🎲 Close registration and draw</Button>
        </Card>
      )}
    </div>
  );
}
