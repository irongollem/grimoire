/*
 * Decline (#1456, decision 12 "decline and ruins"): how far a place has fallen, drawn from the same town. Only ink:
 * the model's buildings, walls, bridges and roads are never changed, and `none` is the drawing before decline
 * existed, op for op. Which things fall is one deterministic choice per thing, in this file, so every layer agrees:
 * a house that is a shell in the roofs is a shell in its lights, its yard and its trees.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { quantise } from "@/mapwright/lib/town/params";
import type { Decline } from "@/mapwright/public/ink";
import type { Seed } from "@/mapwright/public/types";

/**
 * What falls is a choice about the THING (its id or its place), never about the recipe's seed: a reroll of the seed
 * with a house locked leaves that house standing or fallen exactly as it was. So every hash here uses this one seed.
 */
const FIXED: Seed = 0x0dec11e;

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
 * How well a kind of thing holds out: a resistance of 0.8 falls at a fifth of the ordinary share. 0 is an ordinary
 * house; 1 never falls. Scrub, trees and road tufts are the shares of free ground that grow over.
 */
export const RESISTANCE = { house: 0, wall: 0.25, bridge: 0.15, scrub: 0.85, tree: 0.9, tuft: 0.73 } as const;

/** How well a landmark holds out at each step: waning never touches one, ruined takes about a quarter, abandoned about 69%. */
export const LANDMARK_HOLDS: Record<Decline, number> = { none: 1, waning: 1, ruined: 0.6, abandoned: 0.25 };

/** How well a shell's wall holds out against the gap a run of it has lost: abandoned walls are mostly foundations. */
export const GAP_HOLDS: Record<Decline, number> = { none: 1, waning: 1, ruined: 0.55, abandoned: 0.4 };

/** How far a road has faded into grass, 0 to 1: the tracks and lanes first, a ruined town keeps its streets. */
export function roadFade(decline: Decline, cls: number): number {
  if (decline === "abandoned") return [0.85, 0.7, 0.5, 0.35][cls] ?? 0;
  if (decline === "ruined") return [0.6, 0.4, 0, 0][cls] ?? 0;
  return 0;
}

/** Whether the decline is the plain drawing. Every layer asks this first, so `none` costs nothing and changes nothing. */
export const isIntact = (decline: Decline) => decline === "none";

/** The share of things of this resistance that have fallen at this step. */
export function fallenShare(decline: Decline, resistance = 0): number {
  return SHARE[decline] * (1 - resistance);
}

/** Whether the thing with this id, at this place, has fallen: the same answer in every layer and on every engine. */
export function falls(decline: Decline, id: string, resistance = 0): boolean {
  if (isIntact(decline)) return false;
  return rand01(FIXED, FALL, hashOf(id), 0) < fallenShare(decline, resistance);
}

/** A landmark has fallen (kept its silhouette, breached), by its own resistance for the step. */
export const landmarkFalls = (decline: Decline | undefined, landmarkId: string): boolean =>
  !!decline && !isIntact(decline) && falls(decline, `landmark:${landmarkId}`, LANDMARK_HOLDS[decline]);

/**
 * Whether a stone tower of a town wall is a stump. One decision per tower, keyed by where it stands and nothing else,
 * asked by the plan hands (a stump and rubble) and by the monk (no tower, rubble at its foot) alike.
 */
export const towerFalls = (decline: Decline | undefined, x: number, y: number): boolean =>
  !!decline && falls(decline, `tower:${quantise(x)}_${quantise(y)}`, RESISTANCE.wall);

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
export function stillLit(decline: Decline, id: string): boolean {
  if (!decline || isIntact(decline)) return true;
  if (falls(decline, id, RESISTANCE.house)) return false;
  return rand01(FIXED, LIT, hashOf(id), 0) < LIT_SHARE[decline];
}

/** Whether a landmark's windows glow at night: never a fallen one, and an abandoned town's great buildings are dim like its houses. */
export function landmarkLit(decline: Decline | undefined, landmarkId: string): boolean {
  if (!decline || isIntact(decline)) return true;
  if (landmarkFalls(decline, landmarkId)) return false;
  return rand01(FIXED, LIT, hashOf(`landmark:${landmarkId}`), 0) < LIT_SHARE[decline];
}

/**
 * The souls a decline leaves, for the title plate and for any readout of the year: a waning town keeps the share its
 * houses keep (about, to ten once there are hundreds); ruined and abandoned places have no count to give. One
 * function, so the plate and the Year readout cannot disagree.
 */
export function soulsLeft(decline: Decline | undefined, souls: number): number {
  if (!decline || decline !== "waning") return souls;
  const left = Math.round(souls * (1 - fallenShare("waning")));
  return left >= 100 ? Math.round(left / 10) * 10 : left;
}
