/**
 * What an episode's shots may say about each other: which are played in the body, which pair up in a split screen,
 * where word pops are allowed. One check for both ends: `promo:record` runs it on the episode, so a mistake costs
 * no filming, and the assembler on the manifest, so an old or hand-written one is held to the same rules.
 */
import { validatePops } from "./pops";
import type { Format, Pop } from "./types";

export interface RuleShot {
  id: string;
  narration: string;
  hookOnly?: true;
  splitOnly?: true;
  split?: { with: string };
  pops?: Pop[];
}

/** A shot the body plays on its own: not the hook's source filmed apart, not the lower half of a split screen. */
export function playedInBody(shot: Pick<RuleShot, "hookOnly" | "splitOnly">): boolean {
  return !shot.hookOnly && !shot.splitOnly;
}

export function validateShotRules(shots: RuleShot[], format: Format | undefined, hookShot?: string): void {
  const byId = new Map(shots.map((s) => [s.id, s]));
  const paired = new Set(shots.flatMap((s) => (s.split ? [s.split.with] : [])));
  for (const s of shots) {
    if (s.split) {
      if (format === "youtube") throw new Error(`Shot ${s.id}: a split screen is for Reels, a YouTube video's frame is landscape.`);
      const other = byId.get(s.split.with);
      if (other === undefined) throw new Error(`Shot ${s.id}: split names shot ${s.split.with}, which the episode does not have.`);
      if (other === s) throw new Error(`Shot ${s.id}: a shot cannot be split with itself.`);
      if (other.split) throw new Error(`Shot ${s.id}: it is split with ${other.id}, which is itself split; a screen holds two clips.`);
      if (s.hookOnly || s.splitOnly) throw new Error(`Shot ${s.id}: a split shot is played in the body, so it is neither hook-only nor split-only.`);
    }
    if (s.splitOnly) {
      if (s.hookOnly) throw new Error(`Shot ${s.id} is both hook-only and split-only.`);
      if (!paired.has(s.id)) throw new Error(`Shot ${s.id} is split-only, but no shot is split with it: it would not be played at all.`);
    }
    if (s.pops !== undefined && s.pops.length > 0) {
      if (format === "youtube") throw new Error(`Shot ${s.id}: word pops are for Reels.`);
      validatePops(s.id, s.narration, s.pops);
    }
  }
  if (hookShot !== undefined) {
    const h = byId.get(hookShot);
    if (h?.split || h?.splitOnly) throw new Error(`The hook names shot ${hookShot}, which is part of a split screen; the hook shows one clip.`);
  }
}
