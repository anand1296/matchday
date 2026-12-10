import { useMemo, useState } from "react";
import type { BalanceOptions } from "../../engine/balance.ts";
import { generateDraw } from "../../engine/lifecycle.ts";
import { autoBalance, placeWith } from "../../engine/roster.ts";
import type { Entry, Player } from "../../engine/types.ts";
import { rngFromString } from "../../engine/util.ts";
import { uid } from "../../lib/ids.ts";
import { getApi } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";
import { useTournamentCtx } from "./context.tsx";

/** Roster changes an organiser makes from more than one place (the checklist and the Players tab). */
export function useRosterActions() {
  const { t, sport, setView } = useTournamentCtx();
  const [busy, setBusy] = useState(false);
  const kind = t.config.kind;
  // Sports with roles (cricket) spread each role across teams and even out every skill, not just the total.
  const balanceOptions = useMemo<BalanceOptions>(() => ({ roles: sport.specializations.map((s) => s.id), skills: sport.skills.map((s) => s.id) }), [sport]);

  const save = async (players: Player[], entries: Entry[], message?: string): Promise<boolean> => {
    setBusy(true);
    try {
      setView(await getApi().saveRoster(t.id, { players, entries }));
      if (message) toast("success", message);
      return true;
    } catch (error) {
      toastError(error);
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Pairs or teams up everyone who's waiting, as evenly as possible. */
  const autoGroup = (teamCount?: number) => {
    const entries = autoBalance(t.config, t.players, t.entries, rngFromString(`${t.id}:${t.players.length}:${Date.now()}`), () => uid("e"), teamCount, balanceOptions);
    return save(t.players, entries, kind === "double" ? "Pairs made" : "Teams made");
  };

  /** Puts a waiting player with another waiting player, into a pair/team with space, or (teams) into a new team. */
  const placeWaiting = (playerId: string, target: { playerId: string } | { entryId: string } | null) => {
    const teamName = `Team ${t.entries.length + 1}`;
    const out = placeWith(t.config, t.players, t.entries, playerId, target, () => uid("e"), (people) => (kind === "double" ? people.map((p) => p.name).join(" / ") : teamName));
    if (out.error) {
      toastError(new Error(out.error));
      return Promise.resolve(false);
    }
    const name = (id: string) => t.players.find((p) => p.id === id)?.name ?? "";
    const message = target && "playerId" in target ? `${name(playerId)} and ${name(target.playerId)} are a ${kind === "double" ? "pair" : "team"}` : `${name(playerId)} placed`;
    return save(t.players, out.entries, message);
  };

  /** Closes registration and makes the fixtures. */
  const draw = async () => {
    setBusy(true);
    try {
      const out = generateDraw(t.config, t.entries, t.players, `${t.id}:${t.players.length}:${t.entries.length}`);
      setView(await getApi().startDraw(t.id, { entries: out.entries, matches: out.matches }));
      toast("success", "Draw made. Fixtures are live!");
      return true;
    } catch (error) {
      toastError(error);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return { busy, setBusy, save, autoGroup, placeWaiting, draw, balanceOptions };
}
