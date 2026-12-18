/*
 * What the drawn-road and drawn-bridge tests share: a recipe, a town grown once per recipe, and the roads of a drawn
 * feature. Not part of the generator.
 */
import { generateTown } from "@/mapwright/lib/town/generate";
import { makeGround } from "@/mapwright/lib/town/ground";
import type { Ground } from "@/mapwright/lib/town/stageTypes";
import type { Road, TownModel, TownRecipe } from "@/mapwright/public/town";
import type { Drawn, Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

export const recipeOf = (seed: number, strokes: Stroke<TownStrokeKind>[] = [], drawn?: Partial<Drawn>): TownRecipe => ({
  seed,
  strokes,
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
  ...(drawn ? { drawn: { roads: [], walls: [], bridges: [], districts: [], ...drawn } } : {}),
});

const made = new Map<string, TownModel>();
/** The town of a recipe, grown once however many tests ask for it. */
export function townOf(recipe: TownRecipe): TownModel {
  const key = JSON.stringify(recipe);
  const held = made.get(key) ?? generateTown(recipe);
  made.set(key, held);
  return held;
}

/** The centre of the town a seed grows with nothing drawn: the offsets of a test are from here. */
export const centreOf = (seed: number): Point => townOf(recipeOf(seed)).centre;

export const at = (seed: number, ...offsets: Point[]): Point[] => {
  const [x, y] = centreOf(seed);
  return offsets.map(([dx, dy]): Point => [Math.round(x + dx), Math.round(y + dy)]);
};

/** The ground a recipe stands on, for a test that wants to know where the water is. */
export const groundOf = (recipe: TownRecipe): Ground => makeGround(recipe);

/** The roads laid for one drawn road: the road and the pieces after a bridge. */
export const roadsOf = (model: TownModel, drawnId: string): Road[] =>
  model.roads.filter((road) => road.way === `drawn-road-${drawnId}`);

/** A pond-sized channel of water across a line: a brush stroke a hundred metres long and `width` across. */
export const channel = (seed: number, x: number, y0: number, y1: number, width = 24): Stroke<TownStrokeKind> => ({
  id: "channel",
  kind: "water",
  radius: width / 2,
  paths: [at(seed, [x, y0], [x, y1])],
});

export const distanceToLine = (line: readonly Point[], [x, y]: Point): number => {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length2 = dx * dx + dy * dy;
    const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length2));
    best = Math.min(best, Math.sqrt((x - (a[0] + t * dx)) * (x - (a[0] + t * dx)) + (y - (a[1] + t * dy)) * (y - (a[1] + t * dy))));
  }
  return best;
};
