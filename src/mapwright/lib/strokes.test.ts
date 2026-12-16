import { describe, expect, it } from "vitest";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { compileStrokes, type TerrainPoint } from "@/mapwright/lib/strokes";
import { LAND_STROKES, TOWN_STROKES, type Point, type Stroke, type StrokeKind } from "@/mapwright/public/types";

const depths = { waterDepth: 8, rise: 100 };
const kinds: StrokeKind[] = [...new Set<StrokeKind>([...TOWN_STROKES, ...LAND_STROKES])];

/** Every field away from 0 and 1, so a change in either direction shows. */
const base = (height = 20): TerrainPoint => ({ height, cover: 0.5, clear: 0.5, arid: 0.5, frozen: 0.5 });

const line: Point[] = [
  [0, 0],
  [100, 0],
];

const stroke = (kind: StrokeKind, points: Point[] = line, radius = 10): Stroke => ({
  id: `${kind}-${radius}`,
  kind,
  points,
  radius,
});

function sample(strokes: Stroke[], x: number, y: number, start = base()): TerrainPoint {
  compileStrokes(strokes, depths).apply(start, x, y);
  return start;
}

describe("area strokes", () => {
  it.each(kinds)("%s leaves a point beyond radius * 1.25 exactly as it was", (kind) => {
    // Bug: a mask that is not clamped, or a reach that grows with something other than the radius.
    // design: kernel spec, the feather is a quarter of the radius.
    for (const [x, y] of [
      [50, 12.6],
      [50, -12.6],
      [112.6, 0],
      [-10, -10],
    ]) {
      expect(sample([stroke(kind)], x, y)).toEqual(base());
    }
  });

  it.each<[StrokeKind, Partial<TerrainPoint>]>([
    // design: kernel spec. Fields not listed must be untouched.
    ["water", { height: -8, cover: 0 }],
    ["sea", { height: -8, cover: 0 }],
    ["river", { height: -8, cover: 0 }],
    ["land", {}],
    ["high", { height: 120 }],
    ["range", { height: 120 }],
    ["forest", { cover: 1, clear: 0, arid: 0, frozen: 0 }],
    ["clear", { cover: 0, clear: 1 }],
    ["desert", { cover: 0, arid: 1, frozen: 0 }],
    ["ice", { cover: 0, arid: 0, frozen: 1 }],
  ])("%s changes its own fields and no others at its core", (kind, changes) => {
    // Bug: an effect writing the wrong field or forgetting one.
    expect(sample([stroke(kind)], 50, 0)).toEqual({ ...base(), ...changes });
  });

  it.each([-500, -3, 0, 40, 900])("water ends below the surface where the ground was %i m", (height) => {
    // Bug: adding or setting the depth so that high ground stays dry, or deep water is raised.
    const out = sample([stroke("water")], 50, 0, base(height));
    expect(out.height).toBe(Math.min(height, -8));
  });

  it.each([-500, -3, 0, 40])("land ends above the surface where the ground was %i m", (height) => {
    // Bug: land that only nudges the sea bed up, or that flattens ground already high.
    const out = sample([stroke("land")], 50, 0, base(height));
    expect(out.height).toBe(Math.max(height, 2));
  });

  it("runs strokes in array order, so the last mark wins", () => {
    // Bug: grouping by kind or applying newest first.
    expect(sample([stroke("sea"), stroke("land")], 50, 0).height).toBe(2);
    expect(sample([stroke("land"), stroke("sea")], 50, 0).height).toBe(-8);
  });

  it("feathers half way at the radius", () => {
    // Bug: a feather measured from the wrong edge, so the brush paints wider or narrower than its ring.
    expect(sample([stroke("high")], 50, 10).height).toBe(70);
    // and is complete just inside radius - 25%
    expect(sample([stroke("high")], 50, 7.4).height).toBe(120);
  });

  it("peaks a range on the spine", () => {
    // Bug: using the area mask for the rise, which makes a flat-topped plateau.
    const heights = [0, 3, 6, 9].map((y) => sample([stroke("range")], 50, y).height);
    expect(heights[0]).toBeGreaterThan(heights[1]);
    expect(heights[1]).toBeGreaterThan(heights[2]);
    expect(heights[2]).toBeGreaterThan(heights[3]);
  });

  it("paints a disc for a single point", () => {
    // Bug: a dab of the brush, with no segment, doing nothing.
    const dab = [stroke("high", [[5, 5]])];
    expect(sample(dab, 5, 5).height).toBe(120);
    expect(sample(dab, 5, -5).height).toBe(70);
  });

  it.each<[string, Stroke]>([
    ["no points", stroke("high", [])],
    ["radius 0", stroke("high", line, 0)],
    ["a negative radius", stroke("high", line, -10)],
    ["a river of radius 0", stroke("river", line, 0)],
  ])("ignores a stroke with %s", (_name, ignored) => {
    // Bug: a division by a zero feather putting NaN into the terrain, or a phantom course.
    const compiled = compileStrokes([ignored], depths);
    const point = base();
    compiled.apply(point, 0, 0);
    expect(point).toEqual(base());
    expect(compiled.courses).toEqual([]);
  });

  it("still reaches a point near a late segment of a long stroke", () => {
    // Bug: a box built from the wrong end of a segment, or only the first segments kept.
    const zig: Point[] = Array.from({ length: 40 }, (_, i): Point => [i * 100, (i % 2) * 100]);
    expect(sample([stroke("high", zig)], 3750, 55).height).toBe(120);
  });
});

describe("river courses", () => {
  const zigzag: Point[] = [
    [0, 0],
    [40, 40],
    [80, 0],
    [120, 40],
    [160, 0],
  ];

  /** The largest turn between neighbouring segments, as 1 - cos of the angle. */
  function sharpest(points: Point[]): number {
    let worst = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const ax = points[i][0] - points[i - 1][0];
      const ay = points[i][1] - points[i - 1][1];
      const bx = points[i + 1][0] - points[i][0];
      const by = points[i + 1][1] - points[i][1];
      const cos = (ax * bx + ay * by) / Math.sqrt((ax * ax + ay * ay) * (bx * bx + by * by));
      worst = Math.max(worst, 1 - cos);
    }
    return worst;
  }

  const courseFor = (points: Point[], radius = 10) =>
    compileStrokes([stroke("river", points, radius)], depths).courses[0];

  it("smooths a zig-zag and keeps its ends where they were drawn", () => {
    // Bug: the raw stroke used as the course, or smoothing that drags the source and mouth inward.
    const course = courseFor(zigzag);
    expect(sharpest(course.points)).toBeLessThan(sharpest(zigzag) / 2);
    expect(course.points[0]).toEqual([0, 0]);
    expect(course.points[course.points.length - 1]).toEqual([160, 0]);
  });

  it("widens from the source to the full radius at the mouth", () => {
    // Bug: the taper reversed, or a mouth that never reaches the brush radius.
    const { halfWidth, points } = courseFor(zigzag);
    expect(halfWidth).toHaveLength(points.length);
    halfWidth.slice(1).forEach((w, i) => expect(w).toBeGreaterThanOrEqual(halfWidth[i]));
    expect(halfWidth[halfWidth.length - 1]).toBe(10);
    // design: kernel spec, the source is 35% of the mouth.
    expect(halfWidth[0]).toBeCloseTo(3.5, 9);
  });

  it("cuts a channel narrower at the source than at the mouth", () => {
    // Bug: apply using the stroke radius everywhere instead of the course's half-width.
    const river = [stroke("river", line)];
    expect(sample(river, 5, 8).height).toBe(20);
    expect(sample(river, 95, 8).height).toBeLessThan(0);
  });

  it("holds a long river to 256 segments", () => {
    // Bug: spacing from the radius alone, a thousand-kilometre river of millions of points.
    const course = courseFor(
      [
        [0, 0],
        [1_000_000, 0],
      ],
      10,
    );
    expect(course.points.length).toBeLessThanOrEqual(257);
  });

  it.each<[string, Point[]]>([
    ["one point", [[5, 5]]],
    [
      "one point drawn three times",
      [
        [5, 5],
        [5, 5],
        [5, 5],
      ],
    ],
  ])("gives no course and no NaN for %s", (_name, points) => {
    // Bug: a length of 0 dividing the taper, or a click leaving a pond.
    const compiled = compileStrokes([stroke("river", points)], depths);
    const point = base();
    compiled.apply(point, 5, 5);
    expect(compiled.courses).toEqual([]);
    expect(point).toEqual(base());
  });

  it("takes its width from the nearest reach even where the box of a wider one is closer in", () => {
    // Bug: segment boxes padded by their own width, so the narrow nearest reach is skipped and a wide
    // farther one floods the point.
    const hairpin: Point[] = [
      [0, 0],
      [400, 0],
      [400, 22],
      [0, 22],
    ];
    const { courses, apply } = compileStrokes([stroke("river", hairpin)], depths);
    const { points, halfWidth } = courses[0];
    for (let x = 0; x <= 400; x += 5) {
      for (let y = -15; y <= 37; y += 0.5) {
        const hit = nearestOnPolyline(points, x, y);
        const w = halfWidth[hit.segment] + hit.t * (halfWidth[hit.segment + 1] - halfWidth[hit.segment]);
        const point = base();
        apply(point, x, y);
        // Outside 1.25 half-widths of the nearest reach, nothing may change.
        if (hit.distance >= 1.25 * w) expect(point).toEqual(base());
      }
    }
  });
});
