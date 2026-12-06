import type { SportDef } from "../engine/types.ts";

/** One person's self-rating for one sport (1 = just for fun, 10 = very strong). */
export interface SportRating {
  sportId: string;
  /** Overall rating. For multi-skill sports this is the average of the skills. */
  rating: number;
  specialization?: string | null;
  /** Per-skill ratings, only for sports that define skills (cricket: batting, bowling). */
  skills?: Record<string, number>;
}

export const RATING_MIN = 1;
export const RATING_MAX = 10;

export const RATING_WORDS = [
  "", "Just for fun", "Beginner", "Learning", "Casual", "Average",
  "Decent", "Good", "Strong", "Club level", "Elite",
];

export function overallRating(sport: SportDef, entry: Pick<SportRating, "rating" | "skills">): number {
  if (sport.skills.length && entry.skills) {
    const values = sport.skills.map((s) => entry.skills![s.id]).filter((v): v is number => typeof v === "number");
    if (values.length) return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
  }
  return entry.rating;
}

/** Why a rating entry is invalid, or null. Used by the sign-up form and by both APIs. */
export function ratingProblem(sport: SportDef, entry: SportRating): string | null {
  const ok = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= RATING_MIN && n <= RATING_MAX;
  if (sport.skills.length) {
    for (const skill of sport.skills) {
      if (!ok(entry.skills?.[skill.id])) return `Rate your ${skill.name.toLowerCase()} from 1 to 10.`;
    }
    if (sport.specializations.length && !sport.specializations.some((s) => s.id === entry.specialization)) {
      return "Choose a specialization.";
    }
    return null;
  }
  return ok(entry.rating) ? null : "Rate yourself from 1 to 10.";
}

/** Fills in the overall rating for multi-skill sports. */
export function normaliseRating(sport: SportDef, entry: SportRating): SportRating {
  return { ...entry, rating: overallRating(sport, entry) };
}
