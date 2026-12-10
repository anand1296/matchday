import { configProblems } from "../engine/config.ts";
import type { SportDef, TournamentConfig } from "../engine/types.ts";
import { ratingProblem, type SportRating } from "../lib/ratings.ts";
import { ApiError } from "./types.ts";

export const USERNAME_RE = /^[a-z0-9_.-]{3,24}$/;

export function normaliseUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@/, "");
}

export function dobProblem(dob: string, now = new Date()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return "Enter your date of birth.";
  const d = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dob) return "That date doesn't exist.";
  if (d.getUTCFullYear() < 1900) return "Check the year of your date of birth.";
  if (d.getTime() > now.getTime()) return "Your date of birth can't be in the future.";
  return null;
}

export function passwordProblem(password: string, username = ""): string | null {
  const n = [...password].length;
  if (n < 8) return "Choose a password of at least 8 characters.";
  if (n > 128) return "Passwords can be up to 128 characters.";
  if (username && password.toLowerCase() === username.toLowerCase()) return "Your password can't be your username.";
  return null;
}

export function validateIdentity(input: { name: string; username: string; dob: string; email?: string | null; phone?: string | null }) {
  const name = input.name.trim();
  if (!name || name.length > 60) throw new ApiError("Enter your name (up to 60 characters).", "invalid");
  const username = normaliseUsername(input.username);
  if (!USERNAME_RE.test(username)) {
    throw new ApiError("Usernames are 3-24 letters, numbers, dots, dashes or underscores.", "invalid");
  }
  const dob = dobProblem(input.dob);
  if (dob) throw new ApiError(dob, "invalid");
  const email = input.email?.trim() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError("That email doesn't look right.", "invalid");
  const phone = input.phone?.trim() || null;
  if (phone && !/^[+()\d\s.-]{6,20}$/.test(phone)) throw new ApiError("That phone number doesn't look right.", "invalid");
  return { name, username, dob: input.dob, email, phone };
}

export function validateSports(sports: SportRating[], catalog: SportDef[]): SportRating[] {
  const seen = new Set<string>();
  return sports.map((entry) => {
    const sport = catalog.find((s) => s.id === entry.sportId);
    if (!sport) throw new ApiError(`Unknown sport "${entry.sportId}".`, "invalid");
    if (seen.has(entry.sportId)) throw new ApiError(`${sport.name} is listed twice.`, "invalid");
    seen.add(entry.sportId);
    const problem = ratingProblem(sport, entry);
    if (problem) throw new ApiError(`${sport.name}: ${problem}`, "invalid");
    return entry;
  });
}

const MAX_EVENT_MS = 31 * 24 * 3600_000;

/**
 * When a tournament is played, checked against its registration deadline (same rules as the server):
 * an end needs a start and comes after it, within a month; registration closes by the start.
 */
export function scheduleProblem(startsAt: string | null | undefined, endsAt: string | null | undefined, deadline: string, registrationOpen = true): string | null {
  const start = startsAt ? new Date(startsAt).getTime() : null;
  const end = endsAt ? new Date(endsAt).getTime() : null;
  if ((startsAt && Number.isNaN(start)) || (endsAt && Number.isNaN(end))) return "That isn't a valid date and time.";
  if (end !== null && start === null) return "Add a start time before an end time.";
  if (start !== null && end !== null) {
    if (end <= start) return "The tournament must end after it starts.";
    if (end - start > MAX_EVENT_MS) return "A tournament can run for up to 31 days.";
  }
  if (registrationOpen && start !== null && new Date(deadline).getTime() > start) return "Registration must close by the time the tournament starts.";
  return null;
}

export function validateTournamentInput(
  input: { name: string; sportId: string; config: TournamentConfig; registrationDeadline: string; maxEntries: number | null; startsAt?: string | null; endsAt?: string | null },
  sport: SportDef | undefined,
  now = Date.now(),
) {
  if (!sport) throw new ApiError("Pick a sport.", "invalid");
  const name = input.name.trim();
  if (!name || name.length > 80) throw new ApiError("Give the tournament a name (up to 80 characters).", "invalid");
  const deadline = new Date(input.registrationDeadline).getTime();
  if (Number.isNaN(deadline)) throw new ApiError("Choose a registration deadline.", "invalid");
  if (deadline <= now) throw new ApiError("The registration deadline must be in the future.", "invalid");
  const problems = configProblems(input.config, sport);
  if (problems.length) throw new ApiError(problems[0], "invalid");
  if (input.maxEntries !== null && (!Number.isInteger(input.maxEntries) || input.maxEntries < 2 || input.maxEntries > 256)) {
    throw new ApiError("The participant limit must be between 2 and 256.", "invalid");
  }
  const schedule = scheduleProblem(input.startsAt, input.endsAt, input.registrationDeadline);
  if (schedule) throw new ApiError(schedule, "invalid");
  return { name };
}
