import { Field } from "../../components/ui.tsx";
import type { ScheduleDraft } from "../../lib/schedule.ts";

/** "When & where" inputs: day, start and end time (or an end day for multi-day events), and venue. */
export function ScheduleFields({ value, onChange, idPrefix }: { value: ScheduleDraft; onChange: (next: ScheduleDraft) => void; idPrefix: string }) {
  const set = (patch: Partial<ScheduleDraft>) => onChange({ ...value, ...patch });
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <fieldset className="mb-2">
      <legend className="text-sm font-semibold text-slate-700 mb-2">When &amp; where (optional)</legend>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3">
        <div className="col-span-2 sm:col-span-2">
          <Field label="Day" htmlFor={id("date")}>
            <input id={id("date")} type="date" value={value.startDate} onChange={(e) => set({ startDate: e.target.value })} />
          </Field>
        </div>
        <Field label="Starts" htmlFor={id("start")}>
          <input id={id("start")} type="time" value={value.startTime} onChange={(e) => set({ startTime: e.target.value })} />
        </Field>
        <Field label="Ends" htmlFor={id("end")} hint={value.multiDay ? undefined : "Past midnight is fine."}>
          <input id={id("end")} type="time" value={value.endTime} onChange={(e) => set({ endTime: e.target.value })} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm text-gray-700 mb-3">
        <input type="checkbox" checked={value.multiDay} onChange={(e) => set({ multiDay: e.target.checked, endDate: e.target.checked ? value.endDate || value.startDate : "" })} />
        Runs over more than one day
      </label>
      {value.multiDay && (
        <Field label="Last day" htmlFor={id("end-date")}>
          <input id={id("end-date")} type="date" min={value.startDate || undefined} value={value.endDate} onChange={(e) => set({ endDate: e.target.value })} />
        </Field>
      )}
      <Field label="Venue" htmlFor={id("venue")} hint="A place name or address. Shown on the tournament page and in calendar invites.">
        <input id={id("venue")} value={value.venue} maxLength={120} onChange={(e) => set({ venue: e.target.value })} placeholder="e.g. Koramangala Club, Table 3" />
      </Field>
    </fieldset>
  );
}
