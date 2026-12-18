/*
 * The brush on a whole town (#1456): a stroke moves nothing it does not touch, nothing is built or planted
 * on painted ground, and a river may be painted from either end.
 *
 * The strokes that move nothing are ones clear of the great roads, at village and town size. A stroke on a
 * great road reroutes it, and a fully grown city ripples further (streets grow one after another and its walls
 * are sized from the whole sheet's ground); neither is held here.
 *
 * `born` is left out of every comparison: lib/town/clock.ts ranks every house of the town in one list, so
 * one house gained or lost near the brush re-dates houses everywhere while leaving them where they stand.
 */
import { describe, expect, it, vi } from "vitest";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { CLIFF_FACE, CLIFF_TAIL } from "@/mapwright/lib/strokes";
import { generateTown } from "@/mapwright/lib/town/generate";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { TREE_KINDS, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

/** Metres past the brush inside which a stroke may still change things. */
const MARGIN = 120;
const VILLAGE = 400;
const TOWN = 2600;

// A town takes a few seconds.
vi.setConfig({ testTimeout: 60_000 });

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
  shape: unknown;
}

const LAYERS: Record<string, (model: TownModel) => Thing[]> = {
  building: (m) =>
    m.buildings.map((b) => ({
      id: b.id,
      born: b.born,
      points: b.parts.flatMap((p) => p.ring),
      shape: b.parts.map((p) => p.ring),
    })),
  road: (m) => m.roads.map((r) => ({ id: r.id, born: Math.min(...r.since[0]), points: r.points, shape: r.points })),
  landmark: (m) =>
    m.landmarks.map((l) => ({
      id: l.id,
      born: l.stages[0].born,
      points: [l.at],
      shape: [l.at, l.stages.map((s) => s.parts.map((p) => p.ring))],
    })),
  square: (m) =>
    m.squares.map((q) => ({
      id: q.id,
      born: q.stages[0].born,
      points: q.stages.flatMap((s) => s.ring),
      shape: q.stages.map((s) => s.ring),
    })),
};

/**
 * What differs far from the stroke among the things on the map at `born`, one line a layer: how many went,
 * moved or appeared, and how near the brush the nearest of them is.
 */
function farChanges(plain: TownModel, painted: TownModel, mark: Stroke, born: number): string[] {
  const margin = (mark.kind === "cliff" ? mark.radius * CLIFF_TAIL : mark.radius) + MARGIN;
  return Object.entries(LAYERS).flatMap(([layer, of]) => {
    const far = (thing: Thing) => thing.points.every((p) => toStroke(mark, p) > margin);
    const before = of(plain);
    const after = of(painted);
    const now = new Map(after.map((thing) => [thing.id, JSON.stringify(thing.shape)]));
    const ids = new Set(before.map((thing) => thing.id));
    const changed = [
      ...before.filter((t) => t.born <= born && far(t) && now.get(t.id) !== JSON.stringify(t.shape)),
      ...after.filter((t) => t.born <= born && far(t) && !ids.has(t.id)),
    ];
    if (changed.length === 0) return [];
    const nearest = Math.round(Math.min(...changed.flatMap((t) => t.points.map((p) => toStroke(mark, p)))));
    return [`${layer}: ${changed.length} changed, the nearest ${nearest} m from the brush`];
  });
}

function expectUntouched(seed: number, mark: Stroke<TownStrokeKind>, population: number): void {
  const plain = town(seed);
  const painted = town(seed, [mark]);
  // The stroke did something, or "nothing far changed" says nothing.
  expect(painted).not.toEqual(plain);
  expect(farChanges(plain, painted, mark, bornForPopulation(population))).toEqual([]);
}

describe("a stroke moves nothing it does not touch", () => {
  // Strokes clear of the great roads. The seed differs for the pond, whose place on seed 7 is on one.
  it.each([
    ["a pond", 21, edge.water],
    ["a forest patch", 7, edge.forest],
    ["a cleared patch", 7, edge.clear],
    ["a cliff", 7, edge.cliff],
  ] as const)("%s at the edge leaves the rest of a village and a town where it was", (_name, seed, mark) => {
    expectUntouched(seed, mark(seed), VILLAGE);
    expectUntouched(seed, mark(seed), TOWN);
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

function expectCleared(things: (m: TownModel) => Point[], inside: (p: Point) => boolean): void {
  const marks = Object.values(inTown());
  // Unpainted, something stands there.
  expect(things(town(7)).filter(inside).length).toBeGreaterThan(0);
  expect(things(town(7, marks)).filter(inside)).toEqual([]);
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
    expectCleared(things, painted(inTown()[kind]));
  });

  it("no field lies on a cliff face", () => {
    expectCleared(fields, onFace(inTown().cliff));
  });

  it("no house stands on a cliff face", () => {
    expectCleared(houses, onFace(inTown().cliff));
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
