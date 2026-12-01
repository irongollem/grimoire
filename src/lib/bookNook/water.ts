/**
 * Water: the painted water in a box, moved. The box's top edge is the far waterline: nothing moves there, and the
 * nearer a row is to the viewer (`f`, 0 at the line, 1 at the box's foot) the more it ripples. With a flow the water
 * also comes nearer or goes away, in true perspective and without end, as it does under a raft (the maintainer, of The
 * Crossing's last scene, 1 Dec 2026: "the wave illusion is perfect! make sure the book nook has it").
 *
 * Pure, and exactly periodic in the scene's loop like every other motion.
 */
import { loopFrequency, mod, type Effect, type Scene } from "./scene.ts";

export type Water = Extract<Effect, { kind: "water" }>;
export type WaterFlow = Water["flow"];

const TAU = Math.PI * 2;
/** Sideways push at the box's foot, as a share of its height, at a strength of 1. */
const RIPPLE = 0.009;
/** How tightly the waves stand: they close up towards the line, as waves on a lake do. */
const CREST = 9;
const PERIOD = 3;
/** How far the glints slide over the water, as a share of the box's height. */
const GLINT = 0.02;
const GLINT_PERIOD = 4.5;
/** How long one swell takes to come in, and how far it carries the water (1 doubles the foot's size). */
const FLOW_PERIOD = 14;
const FLOW_REACH = 0.9;

/** One picture of the water: where its row `f` is read from, and how strongly it is laid over the one before. */
export interface Swell {
  /** Of the way in, 0..FLOW_REACH. */
  d: number;
  alpha: number;
  /** How much of it is seen once the next is laid over it, 0..1. */
  seen: number;
}

/**
 * The pictures of the water at `t`. A still water is one. A flowing one is two half a cycle apart: each grows, and
 * only starts again while the other covers it, so nothing is seen to jump.
 */
export function swellsAt(scene: Pick<Scene, "loop">, flow: WaterFlow, t: number): Swell[] {
  if (flow === "still") return [{ d: 0, alpha: 1, seen: 1 }];
  const turn = loopFrequency(scene.loop, FLOW_PERIOD) * t * (flow === "away" ? -1 : 1);
  const under = mod(turn, 1);
  const over = mod(turn + 0.5, 1);
  const alpha = 1 - Math.abs(2 * over - 1);
  return [
    { d: under * FLOW_REACH, alpha: 1, seen: 1 - alpha },
    { d: over * FLOW_REACH, alpha, seen: alpha },
  ];
}

/** Where a row at `f` is read from in the still painting when the viewer is `d` nearer, and how much wider it is drawn. */
export function rowAt(f: number, d: number): { from: number; scale: number } {
  const scale = 1 + f * d;
  return { from: f / scale, scale };
}

/** How far a row is pushed sideways, as a share of the box's height. */
export function rippleAt(scene: Pick<Scene, "loop">, water: Pick<Water, "strength">, f: number, t: number): number {
  const w = TAU * loopFrequency(scene.loop, PERIOD) * t;
  const crest = CREST * Math.log(f + 0.04);
  return rippleReach(water, f) * (0.7 * Math.sin(w + crest) + 0.3 * Math.sin(2 * w + 2.3 * crest));
}

/** The furthest a row is ever pushed. */
export const rippleReach = (water: Pick<Water, "strength">, f: number) => water.strength * RIPPLE * f;

/** How far the glints over a row have slid, as a share of the box's height, sideways and down. */
export function glintAt(scene: Pick<Scene, "loop">, f: number, t: number): { dx: number; dy: number } {
  const w = TAU * loopFrequency(scene.loop, GLINT_PERIOD) * t;
  return { dx: GLINT * f * Math.sin(w), dy: 0.4 * GLINT * f * Math.cos(w) };
}

/** How brightly the glints lie on it. */
export const glintAlpha = (water: Pick<Water, "strength">) => Math.min(0.8, 0.45 * water.strength);
