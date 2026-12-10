process.env.TZ = "Asia/Kolkata"; // the organiser's zone: India, UTC+5:30

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calendarFile, draftFrom, draftToSchedule, formatSchedule, googleCalendarUrl, inviteText, joinLocal, scheduleStatus, splitLocal } from "../src/lib/schedule.ts";
import { scheduleProblem } from "../src/platform/validate.ts";

// Friday Dec 11 2026, 4-5 PM in Bengaluru.
const START = "2026-12-11T10:30:00.000Z";
const END = "2026-12-11T11:30:00.000Z";
const NOW = new Date("2026-12-10T07:00:00Z");

describe("showing when a tournament is", () => {
  it("formats a same-day range in the viewer's time zone", () => {
    assert.equal(formatSchedule(START, END, { now: NOW, locale: "en-US" })?.replace(/\u202f|\u2009/g, " "), "Fri, Dec 11, 4:00 – 5:00 PM");
  });
  it("adds the zone for messages, and the year when it isn't this year", () => {
    assert.match(formatSchedule(START, END, { now: NOW, locale: "en-IN", withZone: true })!, /IST/);
    assert.match(formatSchedule(START, null, { now: new Date("2025-06-01T00:00:00Z"), locale: "en-US" })!, /2026/);
  });
  it("says nothing without a start", () => {
    assert.equal(formatSchedule(null, null), null);
  });
  it("knows if it's upcoming, on now or over", () => {
    assert.equal(scheduleStatus(START, END, Date.parse("2026-12-11T10:00:00Z")), "upcoming");
    assert.equal(scheduleStatus(START, END, Date.parse("2026-12-11T11:00:00Z")), "now");
    assert.equal(scheduleStatus(START, END, Date.parse("2026-12-11T12:00:00Z")), "over");
    assert.equal(scheduleStatus(START, null, Date.parse("2026-12-11T11:00:00Z")), "now", "a start alone counts as an hour");
  });
});

describe("the When & where form", () => {
  const draft = { startDate: "2026-12-11", startTime: "16:00", endTime: "17:00", endDate: "", multiDay: false, venue: "  Club hall  " };
  it("turns a day and times into UTC instants", () => {
    assert.deepEqual(draftToSchedule(draft), { schedule: { startsAt: START, endsAt: END, venue: "Club hall" }, problem: null });
  });
  it("treats an end time at or before the start as after midnight", () => {
    const { schedule } = draftToSchedule({ ...draft, startTime: "22:00", endTime: "01:00" });
    assert.equal(schedule.endsAt, "2026-12-11T19:30:00.000Z");
  });
  it("runs over several days when asked", () => {
    const { schedule } = draftToSchedule({ ...draft, multiDay: true, endDate: "2026-12-13", endTime: "18:00" });
    assert.equal(schedule.endsAt, "2026-12-13T12:30:00.000Z");
  });
  it("is optional, but a day needs a time and a time needs a day", () => {
    assert.equal(draftToSchedule({ ...draft, startDate: "", startTime: "", endTime: "" }).problem, null);
    assert.ok(draftToSchedule({ ...draft, startTime: "" }).problem);
    assert.ok(draftToSchedule({ ...draft, startDate: "" }).problem);
  });
  it("round-trips through the inputs", () => {
    assert.deepEqual(draftFrom({ startsAt: START, endsAt: END, venue: "Club hall" }), { startDate: "2026-12-11", startTime: "16:00", endTime: "17:00", endDate: "2026-12-11", multiDay: false, venue: "Club hall" });
    assert.deepEqual(splitLocal(null), { date: "", time: "" });
    assert.equal(joinLocal("2026-12-11", ""), null);
  });
});

describe("schedule rules", () => {
  const deadline = "2026-12-11T06:30:00.000Z"; // noon in Bengaluru
  it("accepts a start after registration closes, with or without an end", () => {
    assert.equal(scheduleProblem(START, END, deadline), null);
    assert.equal(scheduleProblem(START, null, deadline), null);
    assert.equal(scheduleProblem(null, null, deadline), null);
  });
  it("rejects an end without a start, an end before the start, and very long events", () => {
    assert.ok(scheduleProblem(null, END, deadline));
    assert.ok(scheduleProblem(END, START, deadline));
    assert.ok(scheduleProblem(START, "2027-02-01T00:00:00Z", deadline));
  });
  it("needs registration to close by the start, while it's still open", () => {
    assert.ok(scheduleProblem("2026-12-11T06:00:00Z", null, deadline));
    assert.equal(scheduleProblem("2026-12-11T06:00:00Z", null, deadline, false), null);
  });
});

describe("calendar invites", () => {
  const event = { id: "abc123", name: "TT Open; doubles, fun", startsAt: START, endsAt: END, venue: "Club hall, Table 3", summary: "Table tennis tournament on Matchday", url: "https://matchday-v1.vercel.app/t/abc123" };
  it("writes a valid .ics event in UTC with escaped text", () => {
    const ics = calendarFile(event, new Date("2026-12-10T00:00:00Z"));
    for (const line of ["BEGIN:VCALENDAR", "DTSTART:20261211T103000Z", "DTEND:20261211T113000Z", "SUMMARY:TT Open\\; doubles\\, fun", "LOCATION:Club hall\\, Table 3", "UID:abc123@matchday", "END:VCALENDAR"]) {
      assert.ok(ics.includes(`${line}\r\n`), line);
    }
    for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  });
  it("folds long lines without breaking characters", () => {
    const ics = calendarFile({ ...event, name: "टेबल टेनिस ".repeat(12) });
    const unfolded = ics.replace(/\r\n /g, "");
    assert.ok(unfolded.includes(`SUMMARY:${"टेबल टेनिस ".repeat(12)}`));
  });
  it("books a start without an end for an hour", () => {
    assert.ok(calendarFile({ ...event, endsAt: null }).includes("DTEND:20261211T113000Z"));
  });
  it("links to Google Calendar with the event filled in", () => {
    const url = new URL(googleCalendarUrl(event));
    assert.equal(url.hostname, "calendar.google.com");
    assert.equal(url.searchParams.get("dates"), "20261211T103000Z/20261211T113000Z");
    assert.equal(url.searchParams.get("location"), "Club hall, Table 3");
  });
});

describe("the invite message", () => {
  const base = { name: "Table tennis Open", sportName: "Table tennis", sportIcon: "🏓", format: "Doubles", registrationOpen: true, registrationDeadline: "2026-12-11T06:30:00Z", startsAt: START, endsAt: END, venue: "Club hall" };
  it("says what, when, where and the sign-up deadline", () => {
    const text = inviteText(base, NOW);
    assert.match(text, /Join "Table tennis Open" on Matchday/);
    assert.match(text, /🗓 .*Dec 11/);
    assert.match(text, /📍 Club hall/);
    assert.match(text, /Doubles · sign up by/);
  });
  it("leaves out what isn't set, and doesn't ask people to join once registration has closed", () => {
    const text = inviteText({ ...base, startsAt: null, endsAt: null, venue: "", registrationOpen: false }, NOW);
    assert.doesNotMatch(text, /🗓|📍|sign up|Join/);
    assert.match(text, /Follow "Table tennis Open"/);
  });
});
