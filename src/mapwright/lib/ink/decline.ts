/*
 * Decline (#1456, decision 12 "decline and ruins"): how far a place has fallen, drawn from the same town. Only ink:
 * the model's buildings, walls, bridges and roads are never changed, and `none` is the drawing before decline
 * existed, op for op. Which things fall is one deterministic choice per thing, in this file, so every layer agrees:
 * a house that is a shell in the roofs is a shell in its lights, its yard and its trees.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { quantise } from "@/mapwright/lib/town/params";
import type { Decline, DeclineCause } from "@/mapwright/public/ink";
import type { Point, Rect, Seed } from "@/mapwright/public/types";

/**
 * What falls is a choice about the THING (its id or its place), never about the recipe's seed: a reroll of the seed
 * with a house locked leaves that house standing or fallen exactly as it was. So every hash here uses this one seed.
 */
const FIXED: Seed = 0x0dec11e;

/**
 * WHERE THE GENERATOR DECIDES WHICH THINGS FALL FIRST LATER. Today a thing falls by a hash of its id. For the ink
 * side the hook is answered by `DrawInput.core` and `fallsAt` below: a cause (frost) weights the same hash by how far
 * the thing stands from the town's heart, so the outskirts empty first. What remains for the generator, in
 * `lib/town/generate.ts`, is deciding by ward and by role (the poor wards before the market, the unwatched bridge
 * before the gate), which a distance cannot say. Nothing in the model depends on it yet; keep that reading in one place.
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

/**
 * How far a road's stretch has faded where it lies, `roadFade` under a cause: frost drifts over the outer end of a
 * road first (and over a waning town's outer lanes, which the plain decline leaves bare), the core's streets last.
 * With no cause (or no core) it is exactly `roadFade`.
 */
export function roadFadeAt(decline: Decline, ctx: FallContext | undefined, cls: number, x: number, y: number): number {
  if (ctx?.cause !== "frost" || !ctx.core) return roadFade(decline, cls);
  const base = decline === "waning" ? ([0.3, 0.15, 0, 0][cls] ?? 0) : roadFade(decline, cls);
  return Math.min(1, base * (0.55 + 0.9 * reachOf(ctx.core, x, y)));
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

/** The town's heart, in metres of model space: the keep's place or the middle of its houses, and how far its farthest house stands. */
export interface DeclineCore {
  x: number;
  y: number;
  r: number;
  /** The mean reach of the town's houses: weights are divided by their value here, so a cause moves WHICH houses fall and not how many. */
  mean: number;
}

/** What fire or flood has done to a house. */
export type Hurt = "burned" | "scorched" | "drowned" | "awash";

/**
 * Where the town burned and how deep it flooded (built by `harmOf`, harm.ts). Absent everywhere unless the cause is
 * fire or flood or the DM painted a scar, and then every layer draws as it did before either existed.
 */
export interface Harm {
  readonly decline: Decline;
  /** The decline's cause when it is fire or flood; absent for painted scars alone. */
  readonly cause?: "fire" | "flood";
  readonly fire: boolean;
  readonly flood: boolean;
  /** Under a cause, what multiplies the plain share of everything outside it, so the step's share is not passed. */
  readonly rest: number;
  /** 0..1: 0.5 and up burned, 0.25 and up scorched. */
  burn(x: number, y: number): number;
  /** Metres of water; 0 or less where dry. */
  depth(x: number, y: number): number;
  burnRings(rect: Rect, level: number): Point[][];
  floodRings(rect: Rect): Point[][];
}

/** What a layer knows about the fall beyond the step: why, and where the heart is. Absent cause is the plain decline. */
export interface FallContext {
  cause?: DeclineCause;
  core?: DeclineCore;
  harm?: Harm;
}

/** Whether a layer that fire or flood touches draws as it always did: nothing fallen and nothing painted. */
export const untouched = (input: { decline: Decline; harm?: Harm }): boolean => isIntact(input.decline) && !input.harm;

const SPARE = stage("ink.decline.spare");

/** Of the houses a fire reaches, the share that come through only scorched. */
const SPARED = 0.07;

/** What fire or flood has done to the house with this id at this place; undefined where neither reached it. */
export function hurtOf(harm: Harm | undefined, id: string, at: Point): Hurt | undefined {
  if (!harm) return undefined;
  if (harm.fire) {
    const burn = harm.burn(at[0], at[1]);
    if (burn >= 0.5 && rand01(FIXED, SPARE, hashOf(id), 0) >= SPARED) return "burned";
    if (burn >= 0.25) return "scorched";
  }
  if (!harm.flood) return undefined;
  const depth = harm.depth(at[0], at[1]);
  if (depth >= 1) return "drowned";
  return depth > 0.1 ? "awash" : undefined;
}

/** The cause that applies: none when nothing has fallen, whatever was asked. Every layer asks this one function. */
export const causeOf = (decline: Decline, cause: DeclineCause | undefined): DeclineCause | undefined => (isIntact(decline) ? undefined : cause);

/** 0 at the core, 1 at the edge of the town, clamped. */
export function reachOf(core: DeclineCore, x: number, y: number): number {
  const dx = x - core.x;
  const dy = y - core.y;
  return Math.min(1, Math.sqrt(dx * dx + dy * dy) / core.r);
}

/** How much more (or less) of a thing falls at this reach under this cause: the outskirts first, the core last. */
function weightOf(cause: DeclineCause, reach: number): number {
  switch (cause) {
    case "frost":
      return 0.35 + 1.3 * reach;
    // Fire and flood pick by place, through `Harm`; a weight here would pick twice.
    case "fire":
    case "flood":
      return 1;
  }
}

/**
 * The town-wide share a cause leaves fallen: the plain step's, for every cause. A cause changes WHICH things fall,
 * never how many, so a plate or the Year readout counts the same souls with or without it.
 */
export const townShare = (decline: Decline, _cause?: DeclineCause): number => fallenShare(decline);

/**
 * `falls`, weighted by where the thing stands. With no cause (or no core) it is exactly `falls`; under a cause the
 * share is scaled by the reach, capped so it never exceeds 1, and decided by the same hash of the id.
 */
export function fallsAt(decline: Decline, ctx: FallContext | undefined, id: string, resistance: number, x: number, y: number): boolean {
  // Under fire or flood what they did not reach falls evenly, by what is left of the step's share.
  if (ctx?.harm?.cause) return !isIntact(decline) && rand01(FIXED, FALL, hashOf(id), 0) < fallenShare(decline, resistance) * ctx.harm.rest;
  const cause = ctx?.cause;
  if (!cause || !ctx.core) return falls(decline, id, resistance);
  if (isIntact(decline)) return false;
  const share = fallenShare(decline, resistance);
  if (share <= 0) return false;
  const weighted = share * (weightOf(cause, reachOf(ctx.core, x, y)) / weightOf(cause, ctx.core.mean));
  return rand01(FIXED, FALL, hashOf(id), 0) < weighted;
}

/** A house's place in the fall: the context plus where it stands (its footprint's centroid, the one answer every layer uses). */
export interface FallWhere extends FallContext {
  at: Point;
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
export function stillLit(decline: Decline, id: string, where?: FallWhere): boolean {
  // Burned or flooded is dark, whatever the decline is.
  if (where && hurtOf(where.harm, id, where.at)) return false;
  if (!decline || isIntact(decline)) return true;
  if (where ? fallsAt(decline, where, id, RESISTANCE.house, where.at[0], where.at[1]) : falls(decline, id, RESISTANCE.house)) return false;
  return rand01(FIXED, LIT, hashOf(id), 0) < LIT_SHARE[decline];
}

/** Whether a landmark's windows glow at night: never a fallen one, and an abandoned town's great buildings are dim like its houses. */
export function landmarkLit(decline: Decline | undefined, landmarkId: string, where?: FallWhere): boolean {
  if (where && hurtOf(where.harm, `landmark:${landmarkId}`, where.at)) return false;
  if (!decline || isIntact(decline)) return true;
  if (landmarkFalls(decline, landmarkId)) return false;
  return rand01(FIXED, LIT, hashOf(`landmark:${landmarkId}`), 0) < LIT_SHARE[decline];
}
