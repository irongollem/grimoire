/*
 * The brush on a whole town (#1456): a stroke moves nothing it does not touch, nothing is built or planted
 * on painted ground, and a river may be painted from either end.
 *
 * The strokes that move nothing are ones clear of the great roads, at village and town size. A stroke on a
 * great road reroutes it, and a fully grown city ripples further (streets grow one after another and its walls
 * are sized from the whole sheet's ground); neither is held here.
 *
 * Woods and lone trees are compared over the fully grown town's sheet, whatever the population compared: a tree
 * that comes or goes far from the brush is the same leak as a house that does.
 *
 * Only things on the map at the population compared count (the `born` filter), and `born` itself is never
 * compared: lib/town/clock.ts ranks every house of the town in one list, so
 * one house gained or lost near the brush re-dates houses everywhere while leaving them where they stand.
 */
import { describe, expect, it, vi } from "vitest";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { SHEET_HEIGHT, SHEET_WIDTH } from "@/mapwright/public/ink";
import { CLIFF_FACE, CLIFF_TAIL } from "@/mapwright/lib/strokes";
import { generateTown } from "@/mapwright/lib/town/generate";
import { sheetFor } from "@/mapwright/lib/town/view";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { MAX_SOULS, bornForPopulation } from "@/mapwright/lib/town/params";
import { TREE_KINDS, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

/** Metres past the brush inside which a stroke may still change things. */
const MARGIN = 120;
const VILLAGE = 400;
const TOWN = 2600;

// A town takes a few seconds, and two sizes of two towns on a loaded machine take over a minute.
vi.setConfig({ testTimeout: 120_000 });

const recipe = (seed: number, strokes: Stroke<TownStrokeKind>[] = []): TownRecipe => ({
  seed,
  strokes,
  pins: [],
  population: TOWN,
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

/** A point given from the middle of the unpainted town. */
function from(seed: number, dx: number, dy: number): Point {
  const [x, y] = town(seed).centre;
  return [Math.round(x + dx), Math.round(y + dy)];
}

const stroke = (seed: number, kind: TownStrokeKind, radius: number, ...offsets: Point[]): Stroke<TownStrokeKind> => ({
  id: kind,
  kind,
  radius,
  paths: [offsets.map(([dx, dy]) => from(seed, dx, dy))],
});

/** Small strokes at the edge of the grown town, some 350 m from its middle. */
const edge = {
  water: (seed: number) => stroke(seed, "water", 25, [280, -200], [300, -185]),
  forest: (seed: number) => stroke(seed, "forest", 30, [-300, 200], [-270, 220]),
  clear: (seed: number) => stroke(seed, "clear", 30, [-290, -200], [-260, -220]),
  cliff: (seed: number) => stroke(seed, "cliff", 25, [220, 250], [310, 200]),
};

const toStroke = (mark: Stroke, [x, y]: Point) => nearestOnPolyline(mark.paths[0], x, y).distance;

interface Thing {
  id: string;
  born: number;
  points: Point[];
}

/** An orchard tree belongs to a house and is dated with it; a wood stands at every date. */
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

/** Born past every house: the sheet of the fully grown town. */
const FULLY_GROWN = bornForPopulation(MAX_SOULS);

// The sheet is a property of the model, not of each tree: asked afresh for every tree it was 95% of this file's time.
const sheets = new WeakMap<TownModel, ReturnType<typeof sheetFor>>();

function onSheet(model: TownModel, [x, y]: Point): boolean {
  const view = sheets.get(model) ?? sheetFor(model, FULLY_GROWN, SHEET_WIDTH / SHEET_HEIGHT);
  sheets.set(model, view);
  return Math.abs(x - view.cx) <= view.width / 2 && Math.abs(y - view.cy) <= (view.width / 2) * (SHEET_HEIGHT / SHEET_WIDTH);
}

/** Ids are the model's where it has them; a field or a tree is known by where it stands. */
const LAYERS: Record<string, (model: TownModel) => Thing[]> = {
  building: (m) => m.buildings.map((b) => ({ id: b.id, born: b.born, points: b.parts.flatMap((p) => p.ring) })),
  road: (m) => m.roads.map((r) => ({ id: r.id, born: Math.min(...r.since[0]), points: r.points })),
  landmark: (m) =>
    m.landmarks.map((l) => ({
      id: l.id,
      born: l.stages[0].born,
      points: [l.at, ...l.stages.flatMap((s) => s.parts.flatMap((p) => p.ring))],
    })),
  square: (m) => m.squares.map((q) => ({ id: q.id, born: q.stages[0].born, points: q.stages.flatMap((s) => s.ring) })),
  wall: (m) => m.walls.map((w) => ({ id: w.id, born: w.born, points: w.runs.flat() })),
  water: (m) => m.water.map((w) => ({ id: w.id, born: 0, points: w.area.flat() })),
  field: (m) => m.outskirts.fields.map((f) => ({ id: JSON.stringify(f.ring), born: f.born, points: f.ring })),
  // As far as the sheet of the grown town shows them: far off it, a wall ring sized from the whole ground still moves.
  wood: (m) => trees(m, "wood").filter((t) => onSheet(m, t.points[0])),
  lone: (m) => trees(m, "lone").filter((t) => onSheet(m, t.points[0])),
  orchard: (m) => trees(m, "orchard"),
};

/**
 * What differs far from the stroke among the things on the map at `born`, one line a layer. Only each thing's
 * points beyond the margin are compared, so a road that bends near the brush is still held to its far reaches.
 */
function farChanges(plain: TownModel, painted: TownModel, mark: Stroke, born: number): string[] {
  const margin = (mark.kind === "cliff" ? mark.radius * CLIFF_TAIL : mark.radius) + MARGIN;
  const far = (p: Point) => toStroke(mark, p) > margin;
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
    if (changed.length === 0) return [];
    const points = changed.flatMap((id) => [...(before.get(id) ?? []), ...(after.get(id) ?? [])]);
    const nearest = Math.round(Math.min(...points.map((p) => toStroke(mark, p))));
    return [`${layer}: ${changed.length} changed, the nearest ${nearest} m from the brush`];
  });
}

/** Both sizes in one go, so a leak in the village does not hide what the town does. */
function expectUntouched(seed: number, mark: Stroke<TownStrokeKind>): void {
  const plain = town(seed);
  const painted = town(seed, [mark]);
  // The stroke did something, or "nothing far changed" says nothing.
  expect(painted).not.toEqual(plain);
  const changes = [VILLAGE, TOWN].flatMap((population) =>
    farChanges(plain, painted, mark, bornForPopulation(population)).map((line) => `at ${population}: ${line}`),
  );
  expect(changes).toEqual([]);
}

describe("a stroke moves nothing it does not touch", () => {
  // Strokes clear of the great roads. The seed differs for the pond, whose place on seed 7 is on one.
  it.each([
    ["a pond", 21, edge.water],
    ["a forest patch", 7, edge.forest],
    ["a cleared patch", 7, edge.clear],
    ["a cliff", 7, edge.cliff],
  ] as const)("%s at the edge leaves the rest of a village and a town where it was", (_name, seed, mark) => {
    expectUntouched(seed, mark(seed));
  });
});

/** Bigger strokes over ground the unpainted town builds and farms on. */
const inTown = () => ({
  water: stroke(7, "water", 60, [120, -240], [180, -220]),
  clear: stroke(7, "clear", 60, [-220, -150], [-160, -190]),
  forest: stroke(7, "forest", 60, [-220, 180], [-160, 220]),
  cliff: stroke(7, "cliff", 40, [120, 260], [320, 160]),
});

/** Well inside the paint, past its soft edge. */
const painted = (mark: Stroke) => (p: Point) => toStroke(mark, p) <= 0.75 * mark.radius;

/** The middle of a straight cliff's face: low side (right of travel, y south), clear of both ends and both lips. */
function onFace(mark: Stroke): (p: Point) => boolean {
  const [[ax, ay], [bx, by]] = mark.paths[0];
  const length = Math.hypot(bx - ax, by - ay);
  const tx = (bx - ax) / length;
  const ty = (by - ay) / length;
  return ([x, y]) => {
    const along = (x - ax) * tx + (y - ay) * ty;
    const low = (y - ay) * tx - (x - ax) * ty;
    // The face tapers in over 4 face widths at each end.
    return along > 4 * CLIFF_FACE && along < length - 4 * CLIFF_FACE && low > 3 && low < CLIFF_FACE - 3;
  };
}

const houses = (m: TownModel): Point[] =>
  m.buildings.flatMap((b) => b.parts.flatMap((p) => [...p.ring, ringCentroid(p.ring)]));
const fields = (m: TownModel): Point[] => m.outskirts.fields.flatMap((f) => [...f.ring, ringCentroid(f.ring)]);
function loneTrees(m: TownModel): Point[] {
  const { trees } = m.outskirts;
  const out: Point[] = [];
  for (let i = 0; i < trees.length; i += 6) if (TREE_KINDS[trees[i + 5]] === "lone") out.push([trees[i], trees[i + 1]]);
  return out;
}

function woodTrees(m: TownModel): Point[] {
  const { trees } = m.outskirts;
  const out: Point[] = [];
  for (let i = 0; i < trees.length; i += 6) if (TREE_KINDS[trees[i + 5]] === "wood") out.push([trees[i], trees[i + 1]]);
  return out;
}

/** The painted stroke alone, so no other mark can be what emptied the patch. */
function expectCleared(things: (m: TownModel) => Point[], mark: Stroke<TownStrokeKind>, inside: (p: Point) => boolean): void {
  // Unpainted, something stands there.
  expect(things(town(7)).filter(inside).length).toBeGreaterThan(0);
  expect(things(town(7, [mark])).filter(inside)).toEqual([]);
}

describe("what the town builds and plants keeps to the paint", () => {
  it.each([
    ["no house stands in painted water", houses, "water"],
    ["no field lies in painted water", fields, "water"],
    ["no lone tree stands in painted water", loneTrees, "water"],
    ["no house stands on ground painted clear", houses, "clear"],
    ["no field lies on ground painted clear", fields, "clear"],
    ["no lone tree stands on ground painted clear", loneTrees, "clear"],
    ["no house stands in a painted forest", houses, "forest"],
    ["no field lies in a painted forest", fields, "forest"],
  ] as const)("%s", (_name, things, kind) => {
    expectCleared(things, inTown()[kind], painted(inTown()[kind]));
  });

  it("a painted forest stands as woods", () => {
    // Bug: the brush only emptying the ground, or doing nothing where nothing was built.
    const mark = inTown().forest;
    const before = woodTrees(town(7)).filter(painted(mark)).length;
    expect(woodTrees(town(7, [mark])).filter(painted(mark)).length).toBeGreaterThan(before + 50);
  });

  it("no field lies on a cliff face", () => {
    expectCleared(fields, inTown().cliff, onFace(inTown().cliff));
  });

  it("no house stands on a cliff face", () => {
    expectCleared(houses, inTown().cliff, onFace(inTown().cliff));
  });
});

describe("a brushed river runs downhill", () => {
  it("builds the same town whether it was painted from its source or from its mouth", () => {
    // Extended once, so the order of the paths has to be turned round as well as the points in each.
    const drawn: Point[][] = [
      [[-900, -260], [-300, -200]],
      [[-300, -200], [300, -280], [900, -220]],
    ];
    const river = (paths: Point[][]): Stroke<TownStrokeKind> => ({ id: "river", kind: "river", radius: 14, paths });
    const one = town(7, [river(drawn)]);
    const other = town(7, [river(drawn.map((path) => [...path].reverse()).reverse())]);
    expect(one.water).not.toEqual(town(7).water);
    expect(other).toEqual(one);
  });
});
