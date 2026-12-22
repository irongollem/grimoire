/*
 * The one answer to what a town has suffered (#1456 M3b): where it burned and how deep it flooded, from a decline's
 * cause (fire, flood) and from the scars the DM painted. Ink only: nothing here changes the model. What it makes of
 * a house is `hurtOf` in decline.ts; every layer asks these two and none works a field out for itself.
 *
 * Built from the whole model at `t`, never the culled town, so a pan or a window cannot change what burned.
 */
import { causeOf, fallenShare, hurtOf, type Harm } from "@/mapwright/lib/ink/decline";
import { fireTimes, type FireTimes } from "@/mapwright/lib/ink/harmFire";
import { floodRise, type FloodRise } from "@/mapwright/lib/ink/harmFlood";
import { ringsOf, sample, scarDistance } from "@/mapwright/lib/ink/harmGrid";
import { stage } from "@/mapwright/lib/hash";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { valueNoise2 } from "@/mapwright/lib/town/valueNoise";
import { DECLINES, type Decline, type DeclineCause } from "@/mapwright/public/ink";
import type { Building, TownModel } from "@/mapwright/public/town";
import type { Point, Scar, Seed } from "@/mapwright/public/types";

export { hurtOf };
export type { Harm, Hurt } from "@/mapwright/lib/ink/decline";

const FIXED: Seed = 0x0f19e;
const RAGGED = stage("ink.harm.ragged");
const LAP = stage("ink.harm.lap");
const CHAR = stage("ink.harm.char");
const YARDS = stage("ink.harm.yards");

/** The fire's edge, in metres of burning houses, from scorched (burn 0.25) through burned (0.5) to deep in it. */
const BAND = 60;
/** The same edge at a painted burn, in metres. */
const SCAR_BAND = 24;
/** The highest a flood rises at each step, in metres above the bank, and in a town that only pools. */
const CAP: Record<Decline, number> = { none: 0, waning: 1.2, ruined: 2.6, abandoned: 4.5 };
const POOL_CAP: Record<Decline, number> = { none: 0, waning: 0.4, ruined: 0.8, abandoned: 1.3 };
/** Water deeper than this has a place awash (`hurtOf`). */
const AWASH = 0.1;

export interface HarmAsk {
  decline: Decline;
  cause?: DeclineCause;
  scars?: readonly Scar[];
}

type Field = (x: number, y: number) => number;

interface Town {
  houses: Map<number, Point[]>;
  fire: Map<string, FireTimes>;
  flood?: FloodRise;
  harms: Map<string, Harm>;
}

/**
 * Keyed by the list of buildings: a copy of a model with other names (`relabelTown`, `unnamedPlaces`) shares it, and
 * two towns grown on one ground do not (their height lattice is the same object).
 */
const towns = new WeakMap<readonly Building[], Town>();

/** A map that holds its last few answers: a slider going to and fro asks the same two. */
function recall<K, V>(map: Map<K, V>, key: K, keep: number, make: () => V): V {
  const known = map.get(key);
  if (known !== undefined) return known;
  const made = make();
  map.set(key, made);
  if (map.size > keep) map.delete(map.keys().next().value as K);
  return made;
}

const unit = (v: number) => Math.max(0, Math.min(1, v));
const wobble = (st: ReturnType<typeof stage>, x: number, y: number, metres: number) => valueNoise2(FIXED, st, x / metres, y / metres) - 0.5;

/** The painted burn's own strength: 0.5 at its ragged edge. */
function scarBurn(scars: readonly Scar[]): Field {
  const all = scars.map((scar) => ({ radius: scar.radius, from: scarDistance(scar, scar.radius * 1.15 + SCAR_BAND) }));
  return (x, y) => {
    let best = 0;
    for (const { radius, from } of all) {
      const d = from(x, y);
      if (d === Infinity) continue;
      const edge = radius * (0.85 + 0.3 * (wobble(CHAR, x, y, 30) + 0.5));
      best = Math.max(best, unit(0.5 + (edge - d) / SCAR_BAND));
    }
    return best;
  };
}

/** A painted flood is exactly its stroke, deeper toward the middle. */
function scarDepth(scars: readonly Scar[]): Field {
  const all = scars.map((scar) => ({ radius: scar.radius, from: scarDistance(scar, scar.radius) }));
  return (x, y) => {
    let best = 0;
    for (const { radius, from } of all) {
      const d = from(x, y);
      if (d <= radius) best = Math.max(best, 0.6 + 0.9 * (1 - d / radius));
    }
    return best;
  };
}

/** Within this many metres of a building the cause's burn is whole; beyond the second it has nothing to take. */
const YARD = 14;
const PAST_YARD = 46;

/**
 * 1 at a building and its yard, falling to 0 in open country, the edge strayed by place: a town fire chars the
 * town, not the fields round it. Buildings are filed in cells as wide as the reach, so a place asks nine cells.
 */
function byBuildings(points: readonly Point[]): Field {
  const cells = new Map<number, Point[]>();
  const cellOf = (x: number, y: number) => Math.floor(x / PAST_YARD) * 100003 + Math.floor(y / PAST_YARD);
  for (const point of points) {
    const key = cellOf(point[0], point[1]);
    const known = cells.get(key);
    if (known) known.push(point);
    else cells.set(key, [point]);
  }
  return (x, y) => {
    let best = PAST_YARD * PAST_YARD;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const [px, py] of cells.get(cellOf(x + dx * PAST_YARD, y + dy * PAST_YARD)) ?? []) {
          const d = (px - x) * (px - x) + (py - y) * (py - y);
          if (d < best) best = d;
        }
      }
    }
    if (best >= PAST_YARD * PAST_YARD) return 0;
    const away = Math.sqrt(best) + 20 * wobble(YARDS, x, y, 13);
    return unit((PAST_YARD - away) / (PAST_YARD - YARD));
  };
}

/** The value below which `share` of the houses lie (with ties, at least that share); -Infinity for none. */
function quantile(values: readonly number[], share: number): number {
  const count = Math.round(share * values.length);
  return count ? [...values].sort((a, b) => a - b)[count - 1] : -Infinity;
}

/** Undefined when nothing was asked of fire or flood: every layer then draws as it did before either existed. */
export function harmOf(model: TownModel, t: number, ask: HarmAsk): Harm | undefined {
  const asked = causeOf(ask.decline, ask.cause);
  const cause = asked === "fire" || asked === "flood" ? asked : undefined;
  const burned = ask.scars?.filter((s) => s.kind === "burned" && s.paths.some((p) => p.length)) ?? [];
  const flooded = ask.scars?.filter((s) => s.kind === "flooded" && s.paths.some((p) => p.length)) ?? [];
  if (!cause && !burned.length && !flooded.length) return undefined;
  let town = towns.get(model.buildings);
  if (!town) towns.set(model.buildings, (town = { houses: new Map(), fire: new Map(), harms: new Map() }));
  const key = JSON.stringify([ask.decline, cause, t, burned, flooded]);
  return recall(town.harms, key, 2, () => build(model, town, t, ask.decline, cause, burned, flooded));
}

function build(
  model: TownModel,
  town: Town,
  t: number,
  decline: Decline,
  cause: "fire" | "flood" | undefined,
  burned: readonly Scar[],
  flooded: readonly Scar[],
): Harm {
  const middles = (born: number) => model.buildings.filter((b) => b.born <= born && b.parts[0]).map((b) => ({ id: b.id, at: ringCentroid(b.parts[0].ring) }));
  const houses = middles(t);
  const points = houses.map((h) => h.at);
  const paintedBurn = scarBurn(burned);
  const paintedDepth = scarDepth(flooded);

  // The cause's own field as one number per place, smaller first: the fire's time, or the water's rise.
  let order: Field | undefined;
  let pools = false;
  if (cause === "fire") {
    // Never told of the paint: a painted burn only adds, so the cause's own fire burns as it would without it.
    const times = recall(town.fire, String(t), 2, () => fireTimes(model, t, points));
    order = (x, y) => times.timeAt(x, y) + 30 * wobble(RAGGED, x, y, 20);
  } else if (cause === "flood") {
    town.flood ??= floodRise(model, model.buildings.filter((b) => b.parts[0]).map((b) => ringCentroid(b.parts[0].ring)));
    const { riseAt } = town.flood;
    pools = town.flood.pools;
    order = (x, y) => riseAt(x, y) + 0.3 * wobble(LAP, x, y, 25);
  }
  const orders = order ? points.map(([x, y]) => order(x, y)) : [];

  /** The fire's cutoff, or the flood's level, at a step. */
  const levelOf = (step: Decline) => {
    const reached = quantile(orders, fallenShare(step));
    // A hair over the depth that counts as awash, so the house the level was read from is awash.
    return cause === "fire" ? reached : Math.min(reached + AWASH + 1e-9, (pools ? POOL_CAP : CAP)[step]);
  };
  // Only the cause's own fire keeps to the buildings; a painted burn lies exactly where it was painted.
  const near = byBuildings([...points, ...model.landmarks.map((landmark) => landmark.at)]);
  const causeBurn = (level: number): Field =>
    cause === "fire" && order
      ? (x, y) => {
          const reached = level === -Infinity ? 0 : unit(0.5 + (level - order(x, y)) / BAND);
          return reached && reached * near(x, y);
        }
      : () => 0;
  const causeDepth = (level: number): Field => (cause === "flood" && order ? (x, y) => level - order(x, y) : () => 0);

  const level = levelOf(decline);
  const fromFire = causeBurn(level);
  const fromFlood = causeDepth(level);
  const burn: Field = (x, y) => Math.max(paintedBurn(x, y), fromFire(x, y));
  const depth: Field = (x, y) => Math.max(paintedDepth(x, y), fromFlood(x, y));

  /*
   * What the cause leaves of the step's share falls as the plain decline does, outside its reach. The share left is
   * never less than an earlier step's, so a house fallen at one step has not stood up again at the next. Counted
   * without the paint, which adds to the cause and takes nothing from it.
   */
  let rest = 1;
  const share = fallenShare(decline);
  if (cause && share > 0) {
    let left = 0;
    for (const step of DECLINES.slice(1, DECLINES.indexOf(decline) + 1)) {
      const at = levelOf(step);
      const probe = { decline: step, fire: true, flood: true, rest: 1, burn: causeBurn(at), depth: causeDepth(at), floodRings: () => [] };
      const hurt = houses.filter((h) => hurtOf(probe, h.id, h.at)).length / Math.max(1, houses.length);
      if (hurt < 1) left = Math.max(left, (fallenShare(step) - hurt) / (1 - hurt));
    }
    rest = unit(left / share);
  }

  return {
    decline,
    ...(cause && { cause }),
    fire: cause === "fire" || burned.length > 0,
    flood: cause === "flood" || flooded.length > 0,
    rest,
    burn,
    depth,
    floodRings: (rect) => ringsOf(sample(rect, depth), AWASH),
  };
}
