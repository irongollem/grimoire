/*
 * What the tests of drawn walls and districts share (#1456): a town on flat ground, grown once per seed without
 * anything drawn, and the same town with something drawn on it.
 */
import { direction } from "@/mapwright/lib/trig";
import { generateTown } from "@/mapwright/lib/town/generate";
import type { TownModel, TownRecipe } from "@/mapwright/public/town";
import type { Drawn, Point } from "@/mapwright/public/types";

export const recipeOf = (seed: number, over: Partial<TownRecipe> = {}): TownRecipe => ({
  seed,
  strokes: [],
  pins: [],
  population: 2800,
  order: null,
  sprawl: 0.5,
  fortification: 1,
  greenery: 0.5,
  locks: [],
  ...over,
});

const plains = new Map<number, TownModel>();

/** The town as it grows with nothing drawn. */
export function plainTown(seed: number): TownModel {
  let town = plains.get(seed);
  if (!town) {
    town = generateTown(recipeOf(seed));
    plains.set(seed, town);
  }
  return town;
}

/** The same town with something drawn on it. */
export function drawnTown(seed: number, drawn: Partial<Drawn>, over: Partial<TownRecipe> = {}): TownModel {
  return generateTown(recipeOf(seed, { ...over, drawn: { roads: [], walls: [], bridges: [], districts: [], ...drawn } }));
}

export const key = ([x, y]: Point) => `${x},${y}`;

/** A ring of `count` points round `at`, `radius` out. */
export function circle(at: Point, radius: number, count = 16): Point[] {
  return Array.from({ length: count }, (_, i): Point => {
    const [c, s] = direction((2 * Math.PI * i) / count);
    return [at[0] + radius * c, at[1] + radius * s];
  });
}

/** How far a point is from a line. */
export function nearLine(line: readonly Point[], [x, y]: Point): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i];
    const [bx, by] = line[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const span = dx * dx + dy * dy;
    const t = span > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / span)) : 0;
    best = Math.min(best, Math.sqrt((x - ax - t * dx) * (x - ax - t * dx) + (y - ay - t * dy) * (y - ay - t * dy)));
  }
  return best;
}
