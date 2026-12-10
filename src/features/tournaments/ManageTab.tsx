import { useState } from "react";
import { Button, Card, Field, SectionTitle } from "../../components/ui.tsx";
import { fromLocalInput, toLocalInput } from "../../lib/format.ts";
import { draftFrom, draftToSchedule, type ScheduleDraft } from "../../lib/schedule.ts";
import { scheduleProblem } from "../../platform/validate.ts";
import { navigate } from "../../state/route.ts";
import { invalidate } from "../../state/resource.ts";
import { getApi } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";
import { useTournamentCtx } from "./context.tsx";
import { ScheduleFields } from "./ScheduleFields.tsx";

export function ManageTab() {
  const { t, setView } = useTournamentCtx();
  const [name, setName] = useState(t.name);
  const [description, setDescription] = useState(t.description);
  const [deadline, setDeadline] = useState(toLocalInput(t.registrationDeadline));
  const [max, setMax] = useState(t.maxEntries?.toString() ?? "");
  const [schedule, setSchedule] = useState<ScheduleDraft>(() => draftFrom(t));
  const when = draftToSchedule(schedule);
  const scheduleIssue = when.problem ?? scheduleProblem(when.schedule.startsAt, when.schedule.endsAt, fromLocalInput(deadline), t.status === "registration");
  const [admin, setAdmin] = useState("");
  const [confirm, setConfirm] = useState(false);

  const run = async (fn: () => Promise<Parameters<typeof setView>[0]>, message: string) => {
    try {
      setView(await fn());
      toast("success", message);
    } catch (error) {
      toastError(error);
    }
  };

  return (
    <div className="grid gap-5 max-w-2xl">
      <Card>
        <SectionTitle>Details</SectionTitle>
        <Field label="Name" htmlFor="m-name"><input id="m-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Description" htmlFor="m-desc"><textarea id="m-desc" rows={3} value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Registration deadline" htmlFor="m-deadline" hint={t.status !== "registration" ? "Registration is already closed." : undefined}>
          <input id="m-deadline" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </Field>
        <Field label="Maximum entries (blank = no limit)" htmlFor="m-max"><input id="m-max" type="number" min={2} value={max} onChange={(e) => setMax(e.target.value)} /></Field>
        <ScheduleFields idPrefix="m-when" value={schedule} onChange={setSchedule} />
        {scheduleIssue && (
          <p className="text-sm text-amber-700 mb-3" role="alert">
            {scheduleIssue}
          </p>
        )}
        <Button
          disabled={!name.trim() || !!scheduleIssue}
          onClick={() =>
            void run(
              () =>
                getApi().updateTournament(t.id, {
                  name,
                  description,
                  registrationDeadline: fromLocalInput(deadline),
                  maxEntries: max === "" ? null : Number(max),
                  ...when.schedule,
                }),
              "Saved",
            )
          }
        >
          Save changes
        </Button>
      </Card>

      <Card>
        <SectionTitle>Co-organisers</SectionTitle>
        <p className="text-xs text-gray-500 mb-3">Co-organisers can manage players and enter scores. Everyone else can only view.</p>
        <ul className="grid gap-2 mb-3">
          {t.admins.map((a) => (
            <li key={a.userId} className="flex items-center justify-between text-sm">
              <span>@{a.username}{a.userId === t.ownerId && <span className="text-gray-400"> · owner</span>}</span>
              {t.viewer.isOwner && a.userId !== t.ownerId && (
                <Button size="sm" variant="ghost" onClick={() => void run(() => getApi().removeAdmin(t.id, a.userId), "Removed")}>Remove</Button>
              )}
            </li>
          ))}
        </ul>
        <div className="flex items-end gap-2">
          <Field label="Add by username" htmlFor="m-admin"><input id="m-admin" value={admin} onChange={(e) => setAdmin(e.target.value)} /></Field>
          <div className="mb-4"><Button variant="secondary" disabled={!admin.trim()} onClick={() => void run(async () => { const v = await getApi().addAdmin(t.id, admin.trim()); setAdmin(""); return v; }, "Co-organiser added")}>Add</Button></div>
        </div>
      </Card>

      {t.viewer.isOwner && (
        <Card className="border-red-100">
          <SectionTitle>Danger zone</SectionTitle>
          {confirm ? (
            <div className="flex items-center gap-2">
              <span className="text-sm text-red-700">Delete this tournament and all its results?</span>
              <Button variant="danger" onClick={() => void getApi().deleteTournament(t.id).then(() => { invalidate("tournaments"); invalidate(`t:${t.id}`); toast("info", "Tournament deleted"); navigate("/tournaments"); }).catch(toastError)}>Yes, delete</Button>
              <Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
            </div>
          ) : (
            <Button variant="danger" onClick={() => setConfirm(true)}>Delete tournament</Button>
          )}
        </Card>
      )}
    </div>
  );
}
