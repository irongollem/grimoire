/*
 * Decline (#1456, decision 12 "decline and ruins"): how far a place has fallen, drawn from the same town. Only ink:
 * the model's buildings, walls, bridges and roads are never changed, and `none` is the drawing before decline
 * existed, op for op. Which things fall is one deterministic choice per thing, in this file, so every layer agrees:
 * a house that is a shell in the roofs is a shell in its lights, its yard and its trees.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import type { Decline } from "@/mapwright/public/ink";
import type { Seed } from "@/mapwright/public/types";

/**
 * WHERE ROUND 2'S GENERATOR DECIDES WHICH THINGS FALL FIRST LATER. Today a thing falls by a hash of its id, so decline
 * is an even scatter. The generator will read the recipe's decline in `lib/town/generate.ts` and mark what falls
 * first (the outer ring and the poor wards before the market, the unwatched bridge before the gate), and this file
 * will read the mark instead of the hash. Nothing in the model depends on it yet; keep that reading in one place.
 */
export const GENERATOR_DECLINE_HOOK = "lib/town/generate.ts";

const FALL = stage("ink.decline.fall");

/** How much of the ordinary things (houses, wall runs, bridges, trees to plant) have fallen at each step. */
const SHARE: Record<Decline, number> = { none: 0, waning: 0.2, ruined: 0.62, abandoned: 0.92 };

/**
 * How well a kind of thing holds out: a landmark's resistance 0.8 means it falls at a fifth of the ordinary share, so
 * a ruined temple is still a temple. 0 is an ordinary house; 1 never falls.
 */
export const RESISTANCE = { house: 0, wall: 0.25, bridge: 0.15, landmark: 0.8 } as const;

/** Whether the decline is the plain drawing. Every layer asks this first, so `none` costs nothing and changes nothing. */
export const isIntact = (decline: Decline) => decline === "none";

/** The share of things of this resistance that have fallen at this step. */
export function fallenShare(decline: Decline, resistance = 0): number {
  return SHARE[decline] * (1 - resistance);
}

/** Whether the thing with this id, at this place, has fallen: the same answer in every layer and on every engine. */
export function falls(seed: Seed, decline: Decline, id: string, resistance = 0): boolean {
  if (isIntact(decline)) return false;
  return rand01(seed, FALL, hashOf(id), 0) < fallenShare(decline, resistance);
}

/** A thing's id as a number, so the choice follows the id and not its place in a list. FNV-1a over the code units. */
function hashOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const LIT = stage("ink.decline.lit");

/** Of the houses that still stand, the share whose windows are lit at night. */
const LIT_SHARE: Record<Decline, number> = { none: 1, waning: 0.55, ruined: 0.25, abandoned: 0.1 };

/**
 * Whether a lit window may glow at the house or lamp with this id: a shell never, and the others a thinning share, so
 * a waning town has about half its lights and an abandoned one a few. Intact answers true without asking anything.
 */
export function stillLit(seed: Seed, decline: Decline, id: string): boolean {
  if (!decline || isIntact(decline)) return true;
  if (falls(seed, decline, id, RESISTANCE.house)) return false;
  return rand01(seed, LIT, hashOf(id), 0) < LIT_SHARE[decline];
}
