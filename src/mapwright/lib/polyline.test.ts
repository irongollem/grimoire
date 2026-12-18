import { describe, expect, it } from "vitest";
import {
  arcLengths,
  chaikin,
  nearestOnPolyline,
  polylineBounds,
  resample,
  simplifyLine,
  subdivide,
} from "@/mapwright/lib/polyline";
import type { Point } from "@/mapwright/public/types";

const bent: Point[] = [
  [0, 0],
  [3, 4],
  [3, 10],
];

describe("arcLengths", () => {
  it("accumulates along the line, not from the start point", () => {
    // Bug: straight-line distance from the first point instead of the running length.
    expect(arcLengths(bent)).toEqual([0, 5, 11]);
  });
});

describe("resample", () => {
  it("keeps both ends and spaces the points evenly, across a corner", () => {
    // Bug: stepping by `spacing` and leaving a short stub (or no last point) at the end.
    const line: Point[] = [
      [0, 0],
      [7, 0],
      [7, 4],
    ];
    const out = resample(line, 3);
    // total 11, ceil(11 / 3) = 4 segments of 2.75
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual([0, 0]);
    expect(out[4]).toEqual([7, 4]);
    const along = [0, 2.75, 5.5, 8.25, 11];
    out.forEach(([x, y], i) => {
      // Arc position along the L, which a corner-cutting chord distance would not measure.
      expect(x + y).toBeCloseTo(along[i], 9);
    });
  });

  it("never asks for endless segments when the spacing is not positive", () => {
    // Bug: total / 0 segments, a hung tab.
    expect(resample(bent, 0)).toEqual([
      [0, 0],
      [3, 10],
    ]);
  });
});

describe("subdivide", () => {
  it("cuts each segment on its own, keeping every drawn point", () => {
    // Bug: cuts spread by the length of the whole line, which move when the line grows.
    const short: Point[] = [
      [0, 0],
      [7, 0],
    ];
    expect(subdivide(short, 4)).toEqual([
      [0, 0],
      [3.5, 0],
      [7, 0],
    ]);
    expect(subdivide([...short, [7, 5]], 4)).toEqual([
      [0, 0],
      [3.5, 0],
      [7, 0],
      [7, 2.5],
      [7, 5],
    ]);
  });
});

describe("chaikin", () => {
  it("cuts the corners at the quarter points and pins both ends", () => {
    // Bug: the usual open-curve Chaikin, which pulls a river's source and mouth inward.
    const out = chaikin(
      [
        [0, 0],
        [4, 0],
        [4, 4],
      ],
      1,
    );
    expect(out).toEqual([
      [0, 0],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 3],
      [4, 4],
    ]);
  });

  it("leaves the input as it was", () => {
    // Bug: smoothing the stored stroke in place, which changes the recipe.
    const input: Point[] = [
      [0, 0],
      [4, 0],
      [4, 4],
    ];
    const before = structuredClone(input);
    chaikin(input, 3);
    resample(input, 1);
    expect(input).toEqual(before);
  });
});

describe("nearestOnPolyline", () => {
  it.each<[string, Point[]]>([
    ["a single point", [[3, 4]]],
    [
      "a segment of no length",
      [
        [3, 4],
        [3, 4],
      ],
    ],
  ])("gives a finite distance to %s", (_name, points) => {
    // Bug: 0 / 0 along a degenerate segment, or a single point having no segments at all.
    expect(nearestOnPolyline(points, 0, 0)).toEqual({ distance: 5, segment: 0, t: 0 });
  });

  it("clamps to the ends and names the segment and position", () => {
    // Bug: projecting onto the infinite line, or losing which segment was nearest.
    expect(nearestOnPolyline(bent, 6, 7)).toEqual({ distance: 3, segment: 1, t: 0.5 });
    expect(nearestOnPolyline(bent, -3, -4)).toEqual({ distance: 5, segment: 0, t: 0 });
  });
});

describe("polylineBounds", () => {
  it("pads every side, on both sides of the origin", () => {
    // Bug: the pad added to the minimum instead of taken from it.
    expect(
      polylineBounds(
        [
          [-2, 5],
          [4, -1],
        ],
        1,
      ),
    ).toEqual({ x0: -3, y0: -2, x1: 5, y1: 6 });
  });
});

describe("simplifyLine", () => {
  it("drops points within the tolerance of the line and keeps both ends", () => {
    // Bug: an end dropped, so a stroke shrinks every time it is simplified.
    const line: [number, number][] = [[0, 0], [10, 0.4], [20, 0], [30, 5], [40, 0]];
    expect(simplifyLine(line, 1)).toEqual([[0, 0], [20, 0], [30, 5], [40, 0]]);
    expect(simplifyLine(line, 0)).toEqual(line);
  });

  it("keeps a corner and copies its input", () => {
    // Bug: a tolerance compared to the wrong distance drops the one point that turns the line.
    const out = simplifyLine([[0, 0], [50, 0], [50, 50]], 5);
    expect(out).toEqual([[0, 0], [50, 0], [50, 50]]);
    expect(simplifyLine([[1, 1], [2, 2]], 5)).toEqual([[1, 1], [2, 2]]);
  });
});

