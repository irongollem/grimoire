import { describe, expect, it } from "vitest";
import {
  boxCorners,
  boxHitsSegment,
  boxesOverlap,
  pointInRing,
  ringArea,
  ringCentroid,
  segmentHit,
  simplify,
  type Box,
} from "@/mapwright/lib/town/geom";
import type { Point } from "@/mapwright/public/types";

const box = (x: number, y: number, halfW = 5, halfD = 3, cos = 1, sin = 0): Box => ({
  x,
  y,
  cos,
  sin,
  halfW,
  halfD,
});

describe("segmentHit", () => {
  it.each<[string, Point, Point, Point, Point, number | null]>([
    ["a plain crossing", [0, 0], [10, 0], [4, -1], [4, 1], 0.4],
    ["q just reaching the other line counts", [0, 0], [4, 0], [4, -1], [4, 1], 1],
    ["short of the other line", [0, 0], [3, 0], [4, -1], [4, 1], null],
    ["starting on the other line does not stop it", [4, 0], [10, 0], [4, -1], [4, 1], null],
    ["through the other segment's first end", [0, 0], [10, 0], [4, 0], [4, 5], 0.4],
    ["through the other segment's last end", [0, 0], [10, 0], [4, -5], [4, 0], 0.4],
    ["past the other segment's first end", [0, 0], [10, 0], [4, 1], [4, 5], null],
    ["past the other segment's last end", [0, 0], [10, 0], [4, -5], [4, -1], null],
    ["parallel and on top of each other", [0, 0], [10, 0], [2, 0], [8, 0], null],
    ["a probe of no length", [4, 0], [4, 0], [4, -1], [4, 1], null],
    ["all but parallel, where rounding decides", [0, 0], [10, 0], [2, -1e-12], [8, 1e-12], null],
    ["a wall of no length", [0, 0], [10, 0], [4, 0], [4, 0], null],
  ])("%s", (_bug, p, q, a, b, t) => {
    expect(segmentHit(p, q, a, b)).toBe(t);
  });
});

describe("boxes", () => {
  it("turns and grows its corners with the box", () => {
    // Bug: cos and sin swapped, or grow applied to one side only. Facing south, width runs along y.
    expect(boxCorners(box(10, 20, 5, 3, 0, 1), 1)).toEqual([
      [14, 14],
      [14, 26],
      [6, 26],
      [6, 14],
    ]);
  });

  it("lets touching and barely intruding neighbours stand", () => {
    // Bug: no 0.25 m shrink, so terraced houses refuse each other. Both shrunk edges meet at 9.5 apart.
    expect(boxesOverlap(box(0, 0), box(10, 0))).toBe(false);
    expect(boxesOverlap(box(0, 0), box(9.6, 0))).toBe(false);
    expect(boxesOverlap(box(0, 0), box(9.4, 0))).toBe(true);
  });

  it("finds a gap only the turned box's own side shows", () => {
    // Bug: only one box's axes tested. The diamond's bounding square overlaps, the diamond does not.
    const h = Math.SQRT1_2;
    const square = box(0, 0, 5, 5);
    const diamond = box(9, 9, 5, 5, h, h);
    expect(boxesOverlap(square, diamond)).toBe(false);
    expect(boxesOverlap(diamond, square)).toBe(false);
  });

  it.each<[string, Point, Point, number, boolean]>([
    ["touching a side", [-9, 3], [9, 3], 0, true],
    ["just clear of a side", [-9, 3.1], [9, 3.1], 0, false],
    ["clear, but within the margin", [-9, 4], [9, 4], 1, true],
    ["clear of an end", [5.1, -9], [5.1, 9], 0, false],
    ["cutting a corner", [3, 4], [6, 1], 0, true],
    ["passing outside a corner", [3, 6], [8, 1], 0, false],
    ["stopping short", [-20, 0], [-6, 0], 0, false],
    ["starting past it", [6, 0], [20, 0], 0, false],
    ["a point inside", [1, 1], [1, 1], 0, true],
    ["a point outside", [8, 1], [8, 1], 0, false],
  ])("segment %s", (_bug, a, b, margin, hit) => {
    expect(boxHitsSegment(box(0, 0), a, b, margin)).toBe(hit);
  });

  it("reads the segment in the box's frame", () => {
    // Bug: the rotation dropped or reversed. Turned a quarter, the box reaches 5 south and 3 east.
    const turned = box(100, 100, 5, 3, 0, 1);
    expect(boxHitsSegment(turned, [100, 104.5], [101, 104.5], 0)).toBe(true);
    expect(boxHitsSegment(turned, [104.5, 100], [104.5, 101], 0)).toBe(false);
  });
});

describe("rings", () => {
  // An L: a 10 by 10 square less its 5 by 5 south-east quarter.
  const ell: Point[] = [
    [0, 0],
    [10, 0],
    [10, 5],
    [5, 5],
    [5, 10],
    [0, 10],
  ];

  it.each<[string, number, number, boolean]>([
    ["inside", 2, 2, true],
    ["in the notch", 7, 7, false],
    ["level with a corner, inside", 2, 5, true],
    ["level with a corner, outside", -2, 5, false],
  ])("a point %s", (_bug, x, y, inside) => {
    expect(pointInRing(ell, x, y)).toBe(inside);
  });

  it("signs the area by the way the ring turns", () => {
    // Bug: an absolute value, or the closing edge left out.
    const far = ell.map(([x, y]): Point => [x + 100, y + 50]);
    expect(ringArea(far)).toBe(75);
    expect(ringArea([...far].reverse())).toBe(-75);
  });

  it("centres on the area, not on the corners, either way round", () => {
    // Bug: the vertex mean. Squares of 50 at (5, 2.5) and 25 at (2.5, 7.5) balance at (25/6, 25/6).
    for (const ring of [ell, [...ell].reverse()]) {
      const [x, y] = ringCentroid(ring);
      expect(x).toBeCloseTo(25 / 6, 9);
      expect(y).toBeCloseTo(25 / 6, 9);
    }
  });

  it.each<[string, Point[], Point]>([
    ["a straight line", [[0, 0], [10, 0], [2, 0]], [4, 0]],
    ["one point", [[3, 4]], [3, 4]],
    ["a line that rounding gives a sliver of area", [[0, 0], [0.1, 0.3], [0.3, 0.9], [0.7, 2.1]], [0.275, 0.825]],
  ])("falls back to the corners for %s", (_bug, ring, [x, y]) => {
    const centre = ringCentroid(ring);
    expect(centre[0]).toBeCloseTo(x, 9);
    expect(centre[1]).toBeCloseTo(y, 9);
  });

  it("refuses an empty ring", () => {
    // Bug: NaN reaching the model.
    expect(() => ringCentroid([])).toThrow();
  });
});

describe("simplify", () => {
  it("drops what lies within the tolerance and keeps what is further, without touching the input", () => {
    const line: Point[] = [[0, 0], [5, 1], [10, 0], [15, 4], [20, 0]];
    const before = structuredClone(line);
    // (5, 1) is exactly 1 off its chord once (15, 4) has split the line: 10 to 15 is not its chord.
    expect(simplify([[0, 0], [5, 1], [10, 0]], 1)).toEqual([[0, 0], [10, 0]]);
    expect(simplify([[0, 0], [5, 1.1], [10, 0]], 1)).toEqual([[0, 0], [5, 1.1], [10, 0]]);
    expect(simplify(line, 10)).toEqual([[0, 0], [20, 0]]);
    expect(line).toEqual(before);
  });

  it("looks again on both sides of a kept point", () => {
    // Bug: one pass against the end-to-end chord.
    const line: Point[] = [[0, 0], [5, 4], [10, 10], [15, 4], [20, 0]];
    expect(simplify(line, 0.5)).toEqual(line);
  });

  it("keeps the ends of a closed line and of a short one", () => {
    // Bug: a chord of no length dropping the whole loop, or an empty line throwing.
    const loop: Point[] = [[0, 0], [10, 0], [0, 0]];
    expect(simplify(loop, 1)).toEqual(loop);
    expect(simplify([], 1)).toEqual([]);
    expect(simplify([[2, 3]], 1)).toEqual([[2, 3]]);
  });
});
