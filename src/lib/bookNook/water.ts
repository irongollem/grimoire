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
/**
 * How far things go at the box's foot, as shares of its height, at a strength of 1. Water that stays has only its waves
 * to be seen by, so they roll in and everything on them moves more (the maintainer, 1 Dec 2026: the first still water
 * was "too subtle to really notice"); water that travels is already moving.
 */
const REACH = {
  stays: { ripple: 0.016, glint: 0.04, roll: 0.022 },
  travels: { ripple: 0.009, glint: 0.02, roll: 0 },
};
const reachOf = (flow: WaterFlow) => (flow === "still" ? REACH.stays : REACH.travels);
/** How tightly the waves stand: they close up towards the line, as waves on a lake do. */
const CREST = 9;
const PERIOD = 3;
const GLINT_PERIOD = 4.5;
/**
 * How long one swell takes to come in, and how far it carries the water (1 doubles the foot's size). Short and near:
 * twice as far in twice the time goes as fast and blurs the foot, since paint drawn larger is paint drawn softer.
 */
const FLOW_PERIOD = 6;
const FLOW_REACH = 0.45;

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
export function rippleAt(scene: Pick<Scene, "loop">, water: Pick<Water, "strength" | "flow">, f: number, t: number): number {
  const w = TAU * loopFrequency(scene.loop, PERIOD) * t;
  const crest = CREST * Math.log(f + 0.04);
  return rippleReach(water, f) * (0.7 * Math.sin(w + crest) + 0.3 * Math.sin(2 * w + 2.3 * crest));
}

/** The furthest a row is ever pushed. */
export const rippleReach = (water: Pick<Water, "strength" | "flow">, f: number) => water.strength * reachOf(water.flow).ripple * f;

/**
 * Where a row of water that stays is read from as its waves roll in: the paint is drawn out and pressed together row by
 * row, and the crests travel from the line to the foot. Never past `f`, so nothing is read from below the box.
 */
export function rollAt(scene: Pick<Scene, "loop">, water: Pick<Water, "strength" | "flow">, f: number, t: number): number {
  const roll = water.strength * reachOf(water.flow).roll;
  if (roll === 0) return f;
  const w = TAU * loopFrequency(scene.loop, PERIOD) * t;
  return f * (1 - roll + roll * Math.sin(w - CREST * Math.log(f + 0.04)));
}

/** How far the glints over a row have slid, as a share of the box's height, sideways and down. */
export function glintAt(scene: Pick<Scene, "loop">, water: Pick<Water, "flow">, f: number, t: number): { dx: number; dy: number } {
  const w = TAU * loopFrequency(scene.loop, GLINT_PERIOD) * t;
  const { glint } = reachOf(water.flow);
  return { dx: glint * f * Math.sin(w), dy: 0.4 * glint * f * Math.cos(w) };
}

/** How brightly the glints lie on it. */
export const glintAlpha = (water: Pick<Water, "strength">) => Math.min(0.8, 0.45 * water.strength);
