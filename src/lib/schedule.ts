/** When a tournament is played: display text, calendar files and links, and the invite message. */

export interface Schedule {
  startsAt: string | null;
  endsAt: string | null;
  venue: string;
}

/** Calendar entries need an end; a start on its own is booked for an hour. */
export const DEFAULT_EVENT_MS = 3600_000;

const sameYear = (d: Date, now: Date) => d.getFullYear() === now.getFullYear();

/**
 * "Fri, Dec 11, 4:00 – 5:00 PM" in the viewer's time zone and language (year added when it isn't
 * this year). `withZone` adds the zone ("IST"), for messages sent to other people.
 */
export function formatSchedule(startsAt: string | null, endsAt: string | null, { withZone = false, now = new Date(), locale }: { withZone?: boolean; now?: Date; locale?: string } = {}): string | null {
  if (!startsAt) return null;
  const start = new Date(startsAt);
  const options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(sameYear(start, now) ? {} : { year: "numeric" }),
    ...(withZone ? { timeZoneName: "short" } : {}),
  };
  const format = new Intl.DateTimeFormat(locale, options);
  if (!endsAt) return format.format(start);
  return format.formatRange(start, new Date(endsAt));
}

/** "Starts in 3 h", "On now", "Finished" style hint relative to now, or null when there's no start. */
export function scheduleStatus(startsAt: string | null, endsAt: string | null, now = Date.now()): "upcoming" | "now" | "over" | null {
  if (!startsAt) return null;
  const start = new Date(startsAt).getTime();
  const end = endsAt ? new Date(endsAt).getTime() : start + DEFAULT_EVENT_MS;
  if (now < start) return "upcoming";
  return now < end ? "now" : "over";
}

const icsTime = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** RFC 5545 folding: lines over 75 octets continue on the next line after a space. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  out.push(current);
  return out.join("\r\n ");
}

export interface CalendarEvent extends Schedule {
  id: string;
  name: string;
  /** e.g. "Table tennis tournament on Matchday" */
  summary: string;
  url: string;
}

/** An .ics calendar file with one event, for Apple Calendar, Outlook and others. */
export function calendarFile(event: CalendarEvent, now = new Date()): string {
  if (!event.startsAt) throw new Error("No start time");
  const start = new Date(event.startsAt);
  const end = event.endsAt ? new Date(event.endsAt) : new Date(start.getTime() + DEFAULT_EVENT_MS);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Matchday//Tournaments//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.id}@matchday`,
    `DTSTAMP:${icsTime(now)}`,
    `DTSTART:${icsTime(start)}`,
    `DTEND:${icsTime(end)}`,
    `SUMMARY:${icsText(event.name)}`,
    ...(event.venue ? [`LOCATION:${icsText(event.venue)}`] : []),
    `DESCRIPTION:${icsText(`${event.summary}\n${event.url}`)}`,
    `URL:${event.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** A link that opens Google Calendar with the event filled in. */
export function googleCalendarUrl(event: CalendarEvent): string {
  if (!event.startsAt) throw new Error("No start time");
  const start = new Date(event.startsAt);
  const end = event.endsAt ? new Date(event.endsAt) : new Date(start.getTime() + DEFAULT_EVENT_MS);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.name,
    dates: `${icsTime(start)}/${icsTime(end)}`,
    details: `${event.summary}\n${event.url}`,
    ...(event.venue ? { location: event.venue } : {}),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export interface InviteDetails extends Schedule {
  name: string;
  sportName: string;
  sportIcon: string;
  /** "Doubles", "Teams of 5"… */
  format: string;
  registrationOpen: boolean;
  registrationDeadline: string;
}

/** The message sent with a tournament link (the link itself is added by the share sheet or after it). */
export function inviteText(d: InviteDetails, now = new Date()): string {
  const when = formatSchedule(d.startsAt, d.endsAt, { withZone: true, now });
  const deadline = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(d.registrationDeadline));
  return [
    d.registrationOpen ? `${d.sportIcon} Join "${d.name}" on Matchday!` : `${d.sportIcon} Follow "${d.name}" on Matchday`,
    when && `🗓 ${when}`,
    d.venue && `📍 ${d.venue}`,
    d.registrationOpen ? `${d.sportName} · ${d.format} · sign up by ${deadline}` : `${d.sportName} · ${d.format}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Local date ("2026-12-11") and time ("16:00") pieces for date/time inputs, from an ISO instant. */
export function splitLocal(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

/** The ISO instant for a local date and time from inputs, or null when either is missing. */
export function joinLocal(date: string, time: string): string | null {
  if (!date || !time) return null;
  const d = new Date(`${date}T${time}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** What the "When & where" inputs hold while someone is editing. */
export interface ScheduleDraft {
  startDate: string;
  startTime: string;
  endTime: string;
  /** Only used when the tournament runs over several days. */
  endDate: string;
  multiDay: boolean;
  venue: string;
}

export function draftFrom(s: Schedule): ScheduleDraft {
  const start = splitLocal(s.startsAt);
  const end = splitLocal(s.endsAt);
  return { startDate: start.date, startTime: start.time, endTime: end.time, endDate: end.date, multiDay: !!end.date && end.date !== start.date, venue: s.venue };
}

/**
 * Turns the inputs into a schedule, or a problem to show. A same-day end at or before the start time
 * means it finishes after midnight ("10 PM – 1 AM").
 */
export function draftToSchedule(d: ScheduleDraft): { schedule: Schedule; problem: string | null } {
  const venue = d.venue.trim();
  if (!d.startDate && !d.startTime && !d.endTime) return { schedule: { startsAt: null, endsAt: null, venue }, problem: null };
  if (!d.startDate) return { schedule: { startsAt: null, endsAt: null, venue }, problem: "Pick the day it's played." };
  if (!d.startTime) return { schedule: { startsAt: null, endsAt: null, venue }, problem: "Add a start time." };
  const startsAt = joinLocal(d.startDate, d.startTime);
  if (!startsAt) return { schedule: { startsAt: null, endsAt: null, venue }, problem: "That start isn't a valid date and time." };
  if (!d.endTime) return { schedule: { startsAt, endsAt: null, venue }, problem: null };
  let endsAt = joinLocal(d.multiDay && d.endDate ? d.endDate : d.startDate, d.endTime);
  if (!endsAt) return { schedule: { startsAt, endsAt: null, venue }, problem: "That end isn't a valid date and time." };
  if (!d.multiDay && endsAt <= startsAt) {
    const next = new Date(endsAt);
    next.setDate(next.getDate() + 1);
    endsAt = next.toISOString();
  }
  return { schedule: { startsAt, endsAt, venue }, problem: null };
}
