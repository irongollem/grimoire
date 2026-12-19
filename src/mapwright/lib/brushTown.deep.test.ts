/*
 * The brush on a whole town (#1456): nothing is built or planted on painted ground, and a river may be painted from
 * either end. That a stroke moves nothing beyond its reach is town/strokeSuite.ts.
 */

import { describe, expect, it, vi } from "vitest";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { CLIFF_FACE } from "@/mapwright/lib/strokes";
import { generateTown } from "@/mapwright/lib/town/generate";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { TREE_KINDS, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

const TOWN = 2600;

// A town takes a few seconds, and two sizes of two towns on a loaded machine take over a minute.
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

const toStroke = (mark: Stroke, [x, y]: Point) => nearestOnPolyline(mark.paths[0], x, y).distance;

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
