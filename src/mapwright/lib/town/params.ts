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
  // Past 20,000 the clock keeps counting: a city of 50,000 is born 1.3. Up to 20,000 nothing moved (#1456, D17).
  [50000, 1.3],
];

export const MIN_SOULS = BORN_AT[0][0];
export const MAX_SOULS = BORN_AT[BORN_AT.length - 1][0];
/** The last moment of the born clock; a date above it is NEVER. Born 1 is 20,000 souls, as it always was. */
export const MAX_BORN = BORN_AT[BORN_AT.length - 1][1];

/** Raw time to metres from the centre, before the outline's own shape. */
const RADIUS_AT: readonly (readonly [raw: number, metres: number])[] = [
  [0, 0],
  [0.14, 85],
  [0.38, 200],
  [0.78, 470],
  [1, 790],
  // A 50,000-soul city (about 7,600 dwellings, #1456 D17) fills out to about 1.35 km, and its third wall ring,
  // raw 1.3, stands at 1.5 km. Until D17 these rows read 1.2 -> 990 m and 3 -> 2,400 m; everything up to raw 1
  // is as it was, so a town of up to 20,000 souls keeps its shape.
  [1.3, 1500],
  [3, 5500],
];

/**
 * The wall rings a town can earn, inner first: the metres between its vertices, `raw` its outermost possible
 * edge, and `edge`, the raw time of the edge it follows for each moment it can be built (born, raw), rising in
 * both. The two inner rings are the old and the middle town's walls: they follow one edge whatever the
 * fortification, so a slider that only moves when a ring goes up never moves where it stands (and the town is
 * free to outgrow them, which is what the belts outside them are). The outer ring is the city's: it goes up
 * round what the town has grown into by then plus about 140 m, so one built early is small and one built late is
 * large; it was a fixed 1.3 (1,500 m) before, round empty ground in a city that walled early. Calibrated by
 * measuring, over six seeds on real and flat ground and fortification 0.4 to 1, the raw time of the outermost
 * non-farm lot born by the ring's born (about 1.17 to 1.28 on real ground) and adding 0.06. Ring k exists only
 * when the town grows to it and fortification pays for it (tune()).
 */
export const WALL_RINGS: readonly { raw: number; spacing: number; edge: readonly (readonly [born: number, raw: number])[] }[] =
  [
    { raw: 0.36, spacing: 44, edge: [[0, 0.36]] },
    { raw: 0.8, spacing: 60, edge: [[0, 0.8]] },
    {
      raw: 1.3,
      spacing: 80,
      edge: [
        [1.04, 1.23],
        [1.1, 1.255],
        [1.16, 1.275],
        [1.22, 1.29],
      ],
    },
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

/** The raw time ring `ring` of WALL_RINGS follows when it is built at `born`; the ends hold beyond the table. */
export function wallEdge(ring: number, born: number): number {
  return interpolate(WALL_RINGS[ring].edge, born, 0);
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
export const TOWN_HALF = 2500;

export interface Tuning {
  /** Null is the default: crooked in the middle, straighter outward. */
  order: number | null;
  /** Multiplies radii beyond the core. */
  spread: number;
  /** Multiplies gaps and setbacks outside the core. */
  gapScale: number;
  /**
   * When each wall ring of WALL_RINGS is built, on the born clock (0 to MAX_BORN); null is no ring. Inner first,
   * and an earlier ring stays standing inside the later ones.
   */
  wallBorn: [inner: number | null, middle: number | null, outer: number | null];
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
      // Growth earns the third ring from ordinary fortification (0.4): it goes up late on the clock, and the more
      // fortified the earlier, but always after the middle ring (1.22 to 1.04 against 0.92 to 0.70).
      fortification >= 0.4 ? 1.34 - 0.3 * fortification : null,
    ],
    greenery: clamp(recipe.greenery, 0, 1),
  };
}
