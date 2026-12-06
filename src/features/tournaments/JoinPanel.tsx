import { useState } from "react";
import { Button, Card, Field } from "../../components/ui.tsx";
import { entryCapacityLeft } from "../../engine/roster.ts";
import { formatDateTime, timeLeft } from "../../lib/format.ts";
import { href } from "../../state/route.ts";
import { getApi, useUser } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";
import { useTournamentCtx } from "./context.tsx";

/** Join / withdraw for signed-in players. Admins use the Players tab to manage everyone. */
export function JoinPanel() {
  const { t, sport, registrationOpen, setView } = useTournamentCtx();
  const user = useUser();
  const [mode, setMode] = useState<"new" | "existing" | "pool">("new");
  const [teamName, setTeamName] = useState("");
  const [entryId, setEntryId] = useState("");
  const [busy, setBusy] = useState(false);
  const kind = t.config.kind;
  const noun = kind === "double" ? "pair" : "team";
  const next = encodeURIComponent(`/t/${t.id}`);

  const run = async (fn: () => Promise<Parameters<typeof setView>[0]>, message: string) => {
    setBusy(true);
    try {
      setView(await fn());
      toast("success", message);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  };

  if (!registrationOpen) {
    return (
      <Card className="bg-amber-50/70 border-amber-100">
        <p className="font-semibold text-amber-900">Registration is closed</p>
        <p className="text-sm text-amber-800">
          {t.status === "registration" ? `It closed on ${formatDateTime(t.registrationDeadline)}. The organiser will draw the tournament soon.` : "The draw has been made. Follow the fixtures and standings here."}
        </p>
        {t.viewer.playerId && <p className="text-sm text-amber-800 mt-1">You're in. Good luck! 🍀</p>}
      </Card>
    );
  }
  if (!user) {
    return (
      <Card className="bg-emerald-50/70 border-emerald-100">
        <p className="font-semibold text-emerald-900">Want to play?</p>
        <p className="text-sm text-emerald-800 mb-3">Sign in to join before registration closes ({timeLeft(t.registrationDeadline)}).</p>
        <div className="flex gap-2">
          <a href={href(`/signin?next=${next}`)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white hover:text-white text-sm">
            Sign in
          </a>
          <a href={href(`/signup?next=${next}`)} className="px-4 py-2 rounded-xl border border-emerald-300 text-sm">
            Create account
          </a>
        </div>
      </Card>
    );
  }
  const mine = t.players.find((p) => p.id === t.viewer.playerId);
  if (mine) {
    const myEntry = t.entries.find((e) => e.playerIds.includes(mine.id));
    return (
      <Card className="bg-emerald-50/70 border-emerald-100">
        <p className="font-semibold text-emerald-900">✅ You're in{myEntry && kind !== "single" ? `, playing for ${myEntry.name}` : ""}</p>
        <p className="text-sm text-emerald-800 mb-3">You can withdraw until {formatDateTime(t.registrationDeadline)} ({timeLeft(t.registrationDeadline)}).</p>
        <Button variant="secondary" disabled={busy} onClick={() => void run(() => getApi().withdraw(t.id), "You've withdrawn.")}>
          Withdraw
        </Button>
      </Card>
    );
  }
  const open = t.entries.filter((e) => entryCapacityLeft(t.config, e) > 0);
  const full = t.maxEntries !== null && t.entries.length >= t.maxEntries;
  const rated = user.sports.some((s) => s.sportId === sport.id);
  return (
    <Card className="bg-emerald-50/70 border-emerald-100">
      <p className="font-semibold text-emerald-900">Join this tournament</p>
      <p className="text-sm text-emerald-800 mb-3">Registration closes {formatDateTime(t.registrationDeadline)} ({timeLeft(t.registrationDeadline)}).</p>
      {kind !== "single" && (
        <fieldset className="mb-3 grid gap-2 text-sm">
          <legend className="sr-only">How do you want to join?</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="join-mode" checked={mode === "new"} onChange={() => setMode("new")} />
            Start a new {noun}
          </label>
          {mode === "new" && (
            <Field label={`${noun[0].toUpperCase()}${noun.slice(1)} name`} htmlFor="join-team">
              <input id="join-team" value={teamName} onChange={(e) => setTeamName(e.target.value)} maxLength={40} placeholder={kind === "team" ? "e.g. The Smashers" : "e.g. Dream Team"} />
            </Field>
          )}
          <label className="flex items-center gap-2">
            <input type="radio" name="join-mode" checked={mode === "existing"} disabled={open.length === 0} onChange={() => setMode("existing")} />
            Join an existing {noun} {open.length === 0 && "(none with space yet)"}
          </label>
          {mode === "existing" && (
            <select aria-label={`Choose a ${noun}`} value={entryId} onChange={(e) => setEntryId(e.target.value)}>
              <option value="">Choose…</option>
              {open.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.playerIds.length}/{kind === "double" ? 2 : t.config.teamSize})
                </option>
              ))}
            </select>
          )}
          <label className="flex items-center gap-2">
            <input type="radio" name="join-mode" checked={mode === "pool"} onChange={() => setMode("pool")} />
            Just put me in. The organiser will place me
          </label>
        </fieldset>
      )}
      {!rated && <p className="text-xs text-emerald-800 mb-3">Tip: <a href={href("/profile")}>rate yourself in {sport.name}</a> so seeding and team balancing are fair.</p>}
      {full && <p className="text-sm text-red-700 mb-2">This tournament is full.</p>}
      <Button
        disabled={busy || full || (kind !== "single" && ((mode === "new" && !teamName.trim()) || (mode === "existing" && !entryId)))}
        onClick={() =>
          void run(
            () => getApi().join(t.id, kind === "single" || mode === "pool" ? {} : mode === "new" ? { newEntryName: teamName } : { entryId }),
            "You're in! See you on the day.",
          )
        }
      >
        Join{kind === "single" ? "" : mode === "new" ? ` and start ${noun}` : ""}
      </Button>
    </Card>
  );
}
