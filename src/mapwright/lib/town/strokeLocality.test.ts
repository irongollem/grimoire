/*
 * A stroke moves nothing outside its reach, at every population (#1456, baseline.ts). brushTown.test.ts holds
 * the village and the town; this holds the whole of the town's future growth too, up to the 50,000-soul city, and
 * compares the land's woods everywhere, not only on the grown town's sheet.
 *
 * Bug: the generator is a chain of searches, queues and whole-sheet counts, so a pond on the edge re-routed a
 * road, rippled the streets and moved the outer wall ring a kilometre away, at the sizes the slider reaches later.
 */
import { describe, expect, it, vi } from "vitest";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { CLIFF_TAIL } from "@/mapwright/lib/strokes";
import { generateTown } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { TREE_KINDS, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

/** The test of brushTown.test.ts: past the brush, this many metres. */
const MARGIN = 120;
const POPULATIONS = [400, 2600, 7200, 20000, 50000];

vi.setConfig({ testTimeout: 180_000 });

const recipe = (seed: number, strokes: Stroke<TownStrokeKind>[] = []): TownRecipe => ({
  seed,
  strokes,
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
});

const made = new Map<string, TownModel>();
function town(seed: number, strokes: Stroke<TownStrokeKind>[] = []): TownModel {
  const key = JSON.stringify([seed, strokes]);
  const held = made.get(key) ?? generateTown(recipe(seed, strokes));
  made.set(key, held);
  return held;
}

function stroke(seed: number, kind: TownStrokeKind, radius: number, ...offsets: Point[]): Stroke<TownStrokeKind> {
  const [x, y] = town(seed).centre;
  return { id: kind, kind, radius, paths: [offsets.map(([dx, dy]): Point => [Math.round(x + dx), Math.round(y + dy)])] };
}

interface Thing {
  id: string;
  born: number;
  points: Point[];
}

function trees(model: TownModel, kind: (typeof TREE_KINDS)[number]): Thing[] {
  const all = model.outskirts.trees;
  const out: Thing[] = [];
  for (let i = 0; i < all.length; i += 6) {
    if (TREE_KINDS[all[i + 5]] !== kind) continue;
    const at: Point = [all[i], all[i + 1]];
    out.push({ id: `${at}`, born: kind === "orchard" ? all[i + 3] : 0, points: [at] });
  }
  return out;
}

const LAYERS: Record<string, (model: TownModel) => Thing[]> = {
  building: (m) => m.buildings.map((b) => ({ id: b.id, born: b.born, points: b.parts.flatMap((p) => p.ring) })),
  lot: (m) => m.lots.map((l) => ({ id: l.id, born: l.born, points: l.ring })),
  road: (m) => m.roads.map((r) => ({ id: r.id, born: Math.min(...r.since[0]), points: r.points })),
  landmark: (m) =>
    m.landmarks.map((l) => ({ id: l.id, born: l.stages[0].born, points: [l.at, ...l.stages.flatMap((s) => s.parts.flatMap((p) => p.ring))] })),
  square: (m) => m.squares.map((q) => ({ id: q.id, born: q.stages[0].born, points: q.stages.flatMap((s) => s.ring) })),
  wall: (m) => m.walls.map((w) => ({ id: w.id, born: w.born, points: w.runs.flat() })),
  field: (m) => m.outskirts.fields.map((f) => ({ id: JSON.stringify(f.ring), born: f.born, points: f.ring })),
  wood: (m) => trees(m, "wood"),
  lone: (m) => trees(m, "lone"),
  orchard: (m) => trees(m, "orchard"),
};

/** What differs beyond the stroke's reach, among the things on the map at `born`, one line a layer. */
function farChanges(plain: TownModel, painted: TownModel, mark: Stroke, born: number): string[] {
  const margin = (mark.kind === "cliff" ? mark.radius * CLIFF_TAIL : mark.radius) + MARGIN;
  const far = ([x, y]: Point) => nearestOnPolyline(mark.paths[0], x, y).distance > margin;
  return Object.entries(LAYERS).flatMap(([layer, of]) => {
    const farParts = (model: TownModel) =>
      new Map(
        of(model)
          .filter((thing) => thing.born <= born)
          .map((thing) => [thing.id, thing.points.filter(far)] as const)
          .filter(([, points]) => points.length > 0),
      );
    const before = farParts(plain);
    const after = farParts(painted);
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
      (id) => JSON.stringify(before.get(id)) !== JSON.stringify(after.get(id)),
    );
    return changed.length === 0 ? [] : [`${layer}: ${changed.length} changed`];
  });
}

describe("a stroke leaves the town's growth alone beyond its reach", () => {
  it.each([
    ["a pond", 21, () => stroke(21, "water", 25, [280, -200], [300, -185])],
    ["a forest patch", 7, () => stroke(7, "forest", 30, [-300, 200], [-270, 220])],
    ["a forest patch on another seed", 99, () => stroke(99, "forest", 40, [250, 250], [300, 230])],
    ["a cleared patch", 7, () => stroke(7, "clear", 30, [-290, -200], [-260, -220])],
    ["a cliff", 7, () => stroke(7, "cliff", 25, [220, 250], [310, 200])],
  ] as const)("%s, from the village to the city of 50,000", (_name, seed, mark) => {
    const painted = town(seed, [mark()]);
    expect(painted).not.toEqual(town(seed));
    const changes = POPULATIONS.flatMap((population) =>
      farChanges(town(seed), painted, mark(), bornForPopulation(population)).map((line) => `at ${population}: ${line}`),
    );
    expect(changes).toEqual([]);
  });
});
