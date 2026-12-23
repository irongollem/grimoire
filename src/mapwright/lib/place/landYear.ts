/*
 * A land's year (#1456). It only looks back: the land as it stands today is fully grown, and an earlier year shows
 * less of it.
 */

import { MAX_YEAR, youngCalendar } from "@/mapwright/lib/townYears";

/** How long ago a land began when its place does not say. */
const AGE = 1000;

/**
 * The year the land was founded: the place's own start, else a thousand years back. That is held to year 1, unless
 * the calendar is too young for a history or already dated before it.
 */
export function landFounded(today: number, eraStart: number | null): number {
  if (eraStart !== null) return Math.min(today, Math.max(-MAX_YEAR, eraStart));
  return today < 1 || youngCalendar(today) ? today - AGE : Math.max(1, today - AGE);
}

/** How much of the land's history stands in `year` (null is today), 0 to 1. */
export function growthAt(year: number | null, founded: number, today: number): number {
  if (year === null || year >= today || founded >= today) return 1;
  return Math.min(1, Math.max(0, (year - founded) / (today - founded)));
}
