import { isSameThing, type PresentationRef } from "./presented";

/**
 * What a player's screen holds of a presentation: the thing as it was shown, kept after the DM stops so it stays
 * until the player closes it ("Your DM has moved on"). Content is held, never re-resolved, once it has been seen.
 */
export interface Held<T> {
  ref: PresentationRef;
  thing: T;
  /** The DM has stopped, or put something else on the table that this player cannot see. */
  ended: boolean;
}

/** What reading the presented thing through the player's own projection gave. */
export type Resolution<T> = { state: "pending" } | { state: "missing" } | { state: "ready"; thing: T };

/**
 * The next thing held, given what the campaign row says now and what the projection answered.
 *
 * - A live presentation that resolves is held and replaces anything before it (a new `at` is a new one).
 * - A live presentation that does not resolve is never shown: the player was never given it, or it was taken back
 *   (the same thing, which then goes). Replacing what was held with such a thing ends it. One that is still being
 *   read changes nothing, so a refetch does not flicker a held card away.
 * - No live presentation ends what is held; it does not clear it. With nothing held (a reload after the DM stopped)
 *   nothing appears, which is how a presentation that ended before this device saw it never shows.
 */
export function nextHeld<T>(held: Held<T> | null, live: PresentationRef | null, resolution: Resolution<T>): Held<T> | null {
  if (!live) return held && !held.ended ? { ...held, ended: true } : held;
  if (resolution.state === "ready") return { ref: live, thing: resolution.thing, ended: false };
  if (resolution.state === "pending") return held;
  // Nothing this player may see. Something else on the table ends what they were shown; the same thing taken back goes.
  return held && !isSameThing(held.ref, live) ? { ...held, ended: true } : null;
}

/** Whether the held card is showing: open unless this very presentation was closed on this device. */
export function isHeldOpen<T>(held: Held<T> | null, closedAt: string | null): boolean {
  return !!held && held.ref.at !== closedAt;
}
