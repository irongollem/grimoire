/*
 * The numbers every stage of the town generator shares (#1456). The sliders become numbers here and nowhere
 * else, so what a stage depends on shows in its signature.
 *
 * Two clocks. Raw time `s` is spatial: when the town's edge reaches a point. `born` is the population clock,
 * the same for every town: clock.ts turns one into the other by the rank of the dwellings.
 */
import type { TownBand, TownRecipe } from "@/mapwright/public/town";

/** Souls under one roof. */
export const SOULS_PER_DWELLING = 6.6;

/** Born to souls, piecewise linear. The inner points are the band edges. */
const BORN_AT: readonly (readonly [souls: number, born: number])[] = [
  [30, 0],
  [150, 0.14],
  [1000, 0.38],
  [5000, 0.78],
  [20000, 1],
];

export const MIN_SOULS = BORN_AT[0][0];
export const MAX_SOULS = BORN_AT[BORN_AT.length - 1][0];

/** Raw time to metres from the centre, before the outline's own shape. */
const RADIUS_AT: readonly (readonly [raw: number, metres: number])[] = [
  [0, 0],
  [0.14, 85],
  [0.38, 200],
  [0.78, 470],
  [1, 790],
  [1.2, 990],
  [3, 2400],
];

/** Sprawl widens or narrows the town beyond this raw time; the old core never moves. */
const CORE_RAW = 0.38;

/** Linear between the two entries round `x`, clamped to the ends. `rows` rise in both columns. */
function interpolate(rows: readonly (readonly [number, number])[], x: number, from: 0 | 1): number {
  const to = from === 0 ? 1 : 0;
  if (!(x > rows[0][from])) return rows[0][to];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1];
    const b = rows[i];
    if (x <= b[from]) return a[to] + ((x - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
  }
  return rows[rows.length - 1][to];
}

export function bornForPopulation(souls: number): number {
  return interpolate(BORN_AT, souls, 0);
}

export function soulsAtBorn(born: number): number {
  return interpolate(BORN_AT, born, 1);
}

export function bandOf(souls: number): TownBand {
  if (souls < 150) return "hamlet";
  if (souls < 1000) return "village";
  return souls < 5000 ? "town" : "city";
}

function radiusRows(spread: number) {
  return RADIUS_AT.map(([raw, metres]) => [raw, raw > CORE_RAW ? metres * spread : metres] as const);
}

export function rawToRadius(raw: number, spread = 1): number {
  return interpolate(radiusRows(spread), raw, 0);
}

export function radiusToRaw(metres: number, spread = 1): number {
  return interpolate(radiusRows(spread), metres, 1);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

export function smoothstep(low: number, high: number, value: number): number {
  const t = clamp((value - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Half a metre: what positions are rounded to before they key a random draw or an id. */
export function quantise(value: number): number {
  return Math.round(value * 2);
}

/** An id from a position, so it outlives a slider move. Never an array index. */
export function idAt(prefix: string, x: number, y: number): string {
  return `${prefix}${quantise(x)}_${quantise(y)}`;
}

/** The sheet the town is generated on, the same whatever the sliders say. */
export const TOWN_HALF = 1420;

export interface Tuning {
  /** Null is the default: crooked in the middle, straighter outward. */
  order: number | null;
  /** Multiplies radii beyond the core. */
  spread: number;
  /** Multiplies gaps and setbacks outside the core. */
  gapScale: number;
  /** When each wall ring is built, on the born clock; null is no wall. Ring 0 is the inner. */
  wallBorn: [inner: number | null, outer: number | null];
  /** 0..1, 0.5 neutral. */
  greenery: number;
}

export function tune(recipe: TownRecipe): Tuning {
  const fortification = clamp(recipe.fortification, 0, 1);
  return {
    order: recipe.order === null ? null : clamp(recipe.order, 0, 1),
    spread: lerp(0.85, 1.25, clamp(recipe.sprawl, 0, 1)),
    gapScale: lerp(0.6, 1.6, clamp(recipe.sprawl, 0, 1)),
    wallBorn: [
      fortification >= 0.15 ? 0.68 - 0.36 * fortification : null,
      fortification >= 0.4 ? 1.06 - 0.36 * fortification : null,
    ],
    greenery: clamp(recipe.greenery, 0, 1),
  };
}
