/*
 * What the lock tests share (#1456): a town on flat ground with a river, its blocks, and what a lock must hold in
 * any model it is carried into.
 */

import { expect } from "vitest";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { townOnFor } from "@/mapwright/lib/town/townMemo";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { namesIn, wallsIn } from "@/mapwright/lib/town/locks";
import { testGround } from "@/mapwright/lib/town/testGround";
import { NEVER, type Block, type TownLock, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

export const recipe = (over: Partial<TownRecipe> = {}): TownRecipe => ({
  seed: 7,
  strokes: [],
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
  ...over,
});

export const flat = testGround({ river: { y: 60, halfWidth: 12 } });

export const onFlat = (over: Partial<TownRecipe> = {}) => townOnFor(recipe(over), flat);

export const held = (ring: Point[], model: TownModel) =>
  model.buildings.filter((b) => pointInRing(ring, ...ringCentroid(b.parts[0].ring)));

export function middle(model: TownModel, ring: Point[]): number {
  const [x, y] = ringCentroid(ring);
  return Math.sqrt((x - model.centre[0]) * (x - model.centre[0]) + (y - model.centre[1]) * (y - model.centre[1]));
}

/** Lasting blocks of the town itself with houses on them, nearest the centre first. */
export function blocksOf(model: TownModel): Block[] {
  return model.blocks
    .filter((b) => b.gone >= NEVER && held(b.ring, model).length >= 3)
    .sort((a, b) => middle(model, a.ring) - middle(model, b.ring));
}

/** Two lasting blocks that share a stretch of road. */
export function neighbours(model: TownModel): [Block, Block] {
  const blocks = blocksOf(model);
  const edges = (b: Block) =>
    new Set(b.ring.map((p, i) => [p.join(), b.ring[(i + 1) % b.ring.length].join()].sort().join(" ")));
  for (const one of blocks) {
    const own = edges(one);
    const two = blocks.find((b) => b !== one && [...edges(b)].some((edge) => own.has(edge)));
    if (two) return [one, two];
  }
  throw new Error("no two neighbouring blocks");
}

/** The model as it should read once locked: the same, with the blocks inside the rings marked. */
export const marked = (model: TownModel, locks: TownLock[]): TownModel => ({
  ...model,
  blocks: model.blocks.map((b) => ({
    ...b,
    locked: locks.some((lock) => pointInRing(lock.ring, ...ringCentroid(b.ring))),
  })),
});

/** What must be true of any model, locked or not. */
export function broken(model: TownModel): string[] {
  const bad: string[] = [];
  const ids = model.roads.map((r) => r.id);
  if (new Set(ids).size !== ids.length) bad.push("two roads of one id");
  if (ids.some((id) => id.includes("@lock@lock"))) bad.push("a lock of a lock");
  const roads = new Set(ids);
  for (const lot of model.lots) if (!roads.has(lot.road)) bad.push(`lot ${lot.id} on no road ${lot.road}`);
  for (const bridge of model.bridges) if (!roads.has(bridge.road)) bad.push(`bridge ${bridge.id} on no road`);
  for (const gate of model.walls.flatMap((w) => w.gates)) if (!roads.has(gate.road)) bad.push("gate on no road");
  const lots = new Set(model.lots.map((l) => l.id));
  if (lots.size !== model.lots.length) bad.push("two lots of one id");
  for (const b of model.buildings) if (!lots.has(b.lot)) bad.push(`house ${b.id} on no lot`);
  const segments = model.roads.flatMap((road) =>
    road.id.includes("@lock") ? road.points.slice(1).map((p, i) => [road.points[i].join(), p.join()].sort().join(" ")) : [],
  );
  if (new Set(segments).size !== segments.length) bad.push("a locked segment twice");
  return bad;
}

export function holds(lock: TownLock, model: TownModel): void {
  const houses = new Map(model.buildings.map((b) => [b.id, b]));
  const lots = new Map(model.lots.map((l) => [l.id, l]));
  for (const house of lock.buildings) expect(houses.get(house.id)).toEqual(house);
  for (const lot of lock.lots) {
    const now = lots.get(lot.id);
    expect({ ...now, road: "", ward: "" }).toEqual({ ...lot, road: "", ward: "" });
  }
  expect(held(lock.ring, model).map((b) => b.id).filter((id) => !lock.buildings.some((b) => b.id === id))).toEqual([]);
  for (const mark of lock.landmarks) expect(model.landmarks).toContainEqual(mark);
  for (const place of lock.squares) expect(model.squares).toContainEqual(place);
  const off = lock.roads.flatMap((road) =>
    road.points.filter(([x, y]) => !model.roads.some((r) => nearestOnPolyline(r.points, x, y).distance < 0.01)),
  );
  expect(off).toEqual([]);
  // Nothing the town grew runs through the block: every segment inside is one the lock holds.
  const mine = new Set(lock.roads.flatMap((r) => r.points.slice(1).map((p, i) => [r.points[i].join(), p.join()].sort().join(" "))));
  const strangers = model.roads.flatMap((road) =>
    road.points.slice(1).flatMap((p, i) => {
      const a = road.points[i];
      const [x, y] = [(a[0] + p[0]) / 2, (a[1] + p[1]) / 2];
      const own = mine.has([a.join(), p.join()].sort().join(" "));
      return !own && pointInRing(lock.ring, x, y) && nearestOnPolyline([...lock.ring, lock.ring[0]], x, y).distance > 1 ? [road.id] : [];
    }),
  );
  expect(strangers).toEqual([]);
  expect(model.dwellingBorn).toEqual(model.buildings.map((b) => b.born).sort((a, b) => a - b));
  expect(broken(model)).toEqual([]);
}

export const sorted = <T>(items: T[]) => items.map((i) => JSON.stringify(i)).sort();

/** Trees (six numbers each) whose centre is in the ring, as one string a tree. */
export function treesIn(trees: readonly number[], ring: Point[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < trees.length; i += 6) {
    if (pointInRing(ring, trees[i], trees[i + 1])) out.push(trees.slice(i, i + 6).join());
  }
  return out.sort();
}

/** Everything a lock holds, text and wall pieces and trees included, as the model has it now. */
export function holdsAll(lock: TownLock, model: TownModel): void {
  holds(lock, model);
  expect(namesIn(model, lock.ring)).toEqual(lock.names);
  // A gate's road is renamed when the road it stood on was cut, so only the road is left out.
  const bare = (walls: TownLock["walls"]) => walls.map((w) => ({ ...w, gates: w.gates.map((g) => ({ ...g, road: "" })) }));
  expect(sorted(bare(wallsIn(model.walls, lock.ring)))).toEqual(sorted(bare(lock.walls)));
  expect(treesIn(model.outskirts.trees, lock.ring)).toEqual(treesIn(lock.trees, lock.ring));
}

/** A town whose temple stands in a block a wall runs through, which not every seed's does. */
export const NAMED = 5;

/** A block with a temple and a wall in it, and one with a wall and named streets, that are not the same. */
export function namedBlocks(model: TownModel): [Block, Block] {
  const lasting = model.blocks.filter((b) => b.gone >= NEVER);
  const temple = lasting.find(
    (b) => wallsIn(model.walls, b.ring).length > 0 && model.landmarks.some((l) => l.kind === "temple" && pointInRing(b.ring, ...l.at)),
  );
  const street = lasting.find(
    (b) =>
      b !== temple &&
      wallsIn(model.walls, b.ring).length > 0 &&
      Object.keys(namesIn(model, b.ring)).some((id) => id.startsWith("street:st")),
  );
  if (!temple || !street) throw new Error("no block with a temple and a wall, or none with a wall and a street name");
  return [temple, street];
}
