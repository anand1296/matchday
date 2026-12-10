import { useState } from "react";
import { Button, Card, Field, cx } from "../../components/ui.tsx";
import { entryCapacityLeft } from "../../engine/roster.ts";
import { formatDateTime, timeLeft } from "../../lib/format.ts";
import { formatSchedule } from "../../lib/schedule.ts";
import { href } from "../../state/route.ts";
import { getApi, useUser } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";
import { useTournamentCtx } from "./context.tsx";
import { myStatus } from "./flow.ts";
import { AddToCalendarButton, ShareInviteButton } from "./TournamentActions.tsx";

type Mode = "pool" | "new" | "existing";

function Option({ checked, onSelect, title, detail, disabled, testId }: { checked: boolean; onSelect: () => void; title: string; detail: string; disabled?: boolean; testId?: string }) {
  return (
    <label
      data-testid={testId}
      className={cx(
        "flex gap-3 rounded-xl border p-3 cursor-pointer",
        checked ? "border-emerald-400 bg-white ring-2 ring-emerald-100" : "border-gray-200 bg-white",
        disabled && "opacity-50 cursor-not-allowed",
      )}
    >
      <input type="radio" name="join-mode" className="mt-1" checked={checked} disabled={disabled} onChange={onSelect} />
      <span>
        <span className="block font-medium text-slate-800">{title}</span>
        <span className="block text-sm text-gray-600">{detail}</span>
      </span>
    </label>
  );
}

/** Join / withdraw for players, and what happens next once they're in. Organisers manage everyone on the Players tab. */
export function JoinPanel() {
  const { t, sport, registrationOpen, setView, playerName } = useTournamentCtx();
  const user = useUser();
  const kind = t.config.kind;
  const noun = kind === "double" ? "pair" : "team";
  const [mode, setMode] = useState<Mode>("pool");
  const [teamName, setTeamName] = useState("");
  const [entryId, setEntryId] = useState("");
  const [busy, setBusy] = useState(false);
  const next = encodeURIComponent(`/t/${t.id}`);
  const status = myStatus(t);
  const when = formatSchedule(t.startsAt, t.endsAt);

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
    if (status.kind !== "out" && t.status !== "registration") return null; // their matches are shown instead
    if (status.kind !== "out") {
      return (
        <Card className="bg-emerald-50/70 border-emerald-100" data-testid="my-entry">
          <p className="font-semibold text-emerald-900">✅ You're in</p>
          <p className="text-sm text-emerald-800">Registration has closed. The organiser will make the draw soon, and your matches will show here.</p>
        </Card>
      );
    }
    return (
      <Card className="bg-amber-50/70 border-amber-100">
        <p className="font-semibold text-amber-900">Registration is closed</p>
        <p className="text-sm text-amber-800">
          {t.status === "registration" ? `It closed on ${formatDateTime(t.registrationDeadline)}. The organiser will make the draw soon.` : "Follow the fixtures and standings here."}
        </p>
      </Card>
    );
  }

  if (!user) {
    return (
      <Card className="bg-emerald-50/70 border-emerald-100" data-testid="join-panel">
        <p className="font-semibold text-emerald-900">Want to play?</p>
        <p className="text-sm text-emerald-800 mb-3">
          Create a free account (it takes a minute) or sign in, and you'll come straight back here to join. Sign-ups close {timeLeft(t.registrationDeadline)}.
        </p>
        <div className="flex flex-wrap gap-2">
          <a href={href(`/signup?next=${next}`)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white! hover:no-underline text-sm font-medium">
            Create account &amp; join
          </a>
          <a href={href(`/signin?next=${next}`)} className="px-4 py-2 rounded-xl border border-emerald-300 text-sm font-medium">
            I have an account
          </a>
        </div>
      </Card>
    );
  }

  if (status.kind !== "out") {
    const withdraw = (
      <button type="button" className="text-sm text-gray-500 underline hover:text-red-700" disabled={busy} onClick={() => void run(() => getApi().withdraw(t.id), "You've withdrawn.")}>
        Withdraw
      </button>
    );
    const headline =
      status.kind === "grouped"
        ? `You're in, playing with ${status.partners.map((p) => p.name).join(", ")}`
        : status.kind === "needsPartner"
          ? `You're in ${status.entry.name}. It needs ${kind === "double" ? "a partner" : "teammates"}`
          : status.kind === "waiting"
            ? `You're in, waiting for a ${noun}`
            : "You're in";
    const nextUp =
      status.kind === "needsPartner"
        ? `Send your ${kind === "double" ? "partner" : "teammates"} the link and ask them to choose "Join a friend's ${noun}". Otherwise the organiser will find you ${kind === "double" ? "a partner" : "players"}.`
        : status.kind === "waiting"
          ? `The organiser will ${kind === "double" ? "pair you with someone" : "put you in a team"} before the draw.`
          : "The organiser will make the draw after registration closes; your matches will show here.";
    return (
      <Card className="bg-emerald-50/70 border-emerald-100" data-testid="my-entry">
        <p className="font-semibold text-emerald-900">✅ {headline}</p>
        <p className="text-sm text-emerald-800 mt-1">{nextUp}</p>
        {when && <p className="text-sm text-emerald-900 mt-2">🗓 {when}{t.venue && ` · 📍 ${t.venue}`}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {status.kind === "needsPartner" && <ShareInviteButton t={t} sport={sport} organiser={false} />}
          <AddToCalendarButton t={t} sport={sport} />
          <span className="text-xs text-gray-500">You can withdraw until {formatDateTime(t.registrationDeadline)}.</span>
          {withdraw}
        </div>
      </Card>
    );
  }

  const open = t.entries.filter((e) => entryCapacityLeft(t.config, e) > 0);
  const full = t.maxEntries !== null && t.entries.length >= t.maxEntries;
  const rated = user.sports.some((s) => s.sportId === sport.id);
  const firstName = user.name.split(" ")[0];
  const defaultName = `${firstName}'s ${noun}`;
  const options = (
    <fieldset className="grid gap-2 mb-3">
      <legend className="text-sm text-emerald-900 mb-2">How are you playing?</legend>
      <Option
        testId="join-pool"
        checked={mode === "pool"}
        onSelect={() => setMode("pool")}
        title={kind === "double" ? "Find me a partner" : "Put me in a team"}
        detail={`The organiser ${kind === "double" ? "pairs players" : "builds the teams"} before the draw.`}
      />
      <Option
        testId="join-new"
        checked={mode === "new"}
        onSelect={() => setMode("new")}
        title={kind === "double" ? "I'm bringing a partner" : "I'm starting a team"}
        detail={`Start a ${noun}; your ${kind === "double" ? "partner joins it" : "friends join it"} from this page.`}
      />
      {mode === "new" && (
        <div className="pl-3">
          <Field label={`${noun[0].toUpperCase()}${noun.slice(1)} name (optional)`} htmlFor="join-team">
            <input id="join-team" value={teamName} onChange={(e) => setTeamName(e.target.value)} maxLength={40} placeholder={defaultName} />
          </Field>
        </div>
      )}
      {open.length > 0 && (
        <Option
          testId="join-existing"
          checked={mode === "existing"}
          onSelect={() => setMode("existing")}
          title={`Join a friend's ${noun}`}
          detail={`${open.length} ${open.length === 1 ? `${noun} has` : `${noun}s have`} space.`}
        />
      )}
      {mode === "existing" && (
        <div className="pl-3">
          <select aria-label={`Choose a ${noun}`} value={entryId} onChange={(e) => setEntryId(e.target.value)}>
            <option value="">Choose…</option>
            {open.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
                {kind === "team" ? ` (${e.playerIds.length}/${t.config.teamSize})` : ""}
                {e.playerIds.length ? ` · with ${e.playerIds.map(playerName).join(", ")}` : ""}
              </option>
            ))}
          </select>
        </div>
      )}
    </fieldset>
  );

  return (
    <Card className="bg-emerald-50/70 border-emerald-100" data-testid="join-panel">
      <p className="font-semibold text-emerald-900">{t.viewer.isAdmin ? "Playing too?" : "Join this tournament"}</p>
      <p className="text-sm text-emerald-800 mb-3">
        Sign-ups close {formatDateTime(t.registrationDeadline)} ({timeLeft(t.registrationDeadline)}).
      </p>
      {kind !== "single" && options}
      {!rated && (
        <p className="text-xs text-emerald-800 mb-3">
          Tip: <a href={href("/profile")}>rate yourself in {sport.name}</a> so pairings and seeding are fair.
        </p>
      )}
      {full && <p className="text-sm text-red-700 mb-2">This tournament is full.</p>}
      <Button
        disabled={busy || full || (kind !== "single" && mode === "existing" && !entryId)}
        data-testid="join-button"
        onClick={() =>
          void run(
            () => getApi().join(t.id, kind === "single" || mode === "pool" ? {} : mode === "new" ? { newEntryName: teamName.trim() || defaultName } : { entryId }),
            "You're in!",
          )
        }
      >
        {kind === "single" || mode === "pool" ? "Join" : mode === "new" ? `Join and start ${noun}` : `Join ${noun}`}
      </Button>
    </Card>
  );
}
