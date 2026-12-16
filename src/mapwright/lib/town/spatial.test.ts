import { describe, expect, it } from "vitest";
import type { Box } from "@/mapwright/lib/town/geom";
import { createBoxIndex, createSegmentIndex } from "@/mapwright/lib/town/spatial";
import type { RawRoad } from "@/mapwright/lib/town/stageTypes";
import type { Point } from "@/mapwright/public/types";

const road = (id: string, points: Point[]): RawRoad => ({
  id,
  way: id,
  kind: "street",
  points,
  raw: points.map(() => 0),
  stem: null,
});

const found = (index: ReturnType<typeof createSegmentIndex>, x: number, y: number, radius: number) =>
  index.near(x, y, radius).map((s) => `${s.road.id}${s.i}`);

const box = (x: number, y: number, halfW: number, halfD: number): Box => ({ x, y, cos: 1, sin: 0, halfW, halfD });

describe("segment index", () => {
  it("answers each segment once, in the order added", () => {
    // Bug: cell order, or a long segment listed once per cell it crosses.
    const index = createSegmentIndex();
    index.add(road("a", [[200, 10], [-200, 10]]));
    index.add(road("b", [[-100, 0], [-90, 0], [-80, 0]]));
    expect(found(index, 0, 0, 300)).toEqual(["a0", "b0", "b1"]);
  });

  it.each<[string, Point[], number, number, number]>([
    ["just across a cell edge", [[48, 0], [48, 10]], 47.9, 5, 0.2],
    ["ending on a cell edge, asked from beyond it", [[0, 5], [48, 5]], 48, 5, 0],
    ["a long one asked about its middle", [[-500, -500], [500, 500]], 0, 1, 2],
    ["below zero", [[-48.1, -1], [-48.1, -20]], -47.9, -10, 0.3],
    ["of no length", [[96, 96], [96, 96]], 96, 96, 0],
  ])("finds a segment %s", (_bug, points, x, y, radius) => {
    const index = createSegmentIndex();
    index.add(road("a", points));
    expect(found(index, x, y, radius)).toEqual(["a0"]);
  });

  it("leaves out what is cells away", () => {
    // Bug: an index that returns everything.
    const index = createSegmentIndex();
    index.add(road("a", [[500, 500], [510, 500]]));
    expect(found(index, 0, 0, 40)).toEqual([]);
  });
});

describe("box index", () => {
  it("finds an overlap whose centre is several cells off", () => {
    // Bug: searching by the asking box's size only, or one ring of cells. Half-diagonals near 30.
    const index = createBoxIndex();
    index.add(box(0, 0, 29, 3));
    expect(index.overlaps(box(57, 0, 29, 3))).toBe(true);
    expect(index.overlaps(box(30, 0, 2, 2))).toBe(true);
    expect(index.overlaps(box(59, 0, 29, 3))).toBe(false);
  });

  it("lists what may reach the circle, in the order added", () => {
    // Bug: cell order, or testing centres alone so a big box reaching in is missed.
    const big = box(80, 0, 29, 3);
    const small = box(10, 0, 2, 2);
    const index = createBoxIndex();
    index.add(big);
    index.add(small);
    index.add(box(400, 400, 2, 2));
    expect(index.near(52, 0, 45)).toEqual([big, small]);
  });
});
