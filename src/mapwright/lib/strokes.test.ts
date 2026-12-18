import { describe, expect, it } from "vitest";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { cliffEdges, CLIFF_FACE, clipCourses, clipLines, compileStrokes, type TerrainPoint } from "@/mapwright/lib/strokes";
import { LAND_STROKES, TOWN_STROKES, type Point, type Stroke, type StrokeKind } from "@/mapwright/public/types";

const depths = { waterDepth: 8, rise: 100 };
// A cliff is a line with a sign, not a mask round it, so it has its own describe below.
const kinds: StrokeKind[] = [...new Set<StrokeKind>([...TOWN_STROKES, ...LAND_STROKES])].filter((kind) => kind !== "cliff");

/** Every field away from 0 and 1, so a change in either direction shows. */
const base = (height = 20): TerrainPoint => ({ height, cover: 0.5, clear: 0.5, arid: 0.5, frozen: 0.5 });

const line: Point[] = [
  [0, 0],
  [100, 0],
];

const stroke = (kind: StrokeKind, points: Point[] = line, radius = 10): Stroke => extended(kind, [points], radius);

/** A shape of several pen paths. */
const extended = (kind: StrokeKind, paths: Point[][], radius = 10): Stroke => ({
  id: `${kind}-${radius}`,
  kind,
  paths,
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

  it("keeps the soft edge beyond the radius, beside the line and off both ends", () => {
    // Bug: boxes padded by the radius alone, so the outer half of the feather is cut off square.
    for (const [x, y] of [
      [50, 11],
      [50, -11],
      [111, 0],
      [-11, 0],
    ]) {
      expect(sample([stroke("water")], x, y).height).toBeLessThan(20);
    }
  });

  it("covers the union of an extended shape's paths without joining them up", () => {
    // Bug: only the first path painted, or the paths strung into one line across the gap between them.
    const shape = [
      extended("high", [
        [
          [0, 0],
          [100, 0],
        ],
        [],
        [
          [200, 0],
          [300, 0],
        ],
        [[400, 0]],
      ]),
    ];
    for (const x of [50, 250, 400]) expect(sample(shape, x, 0).height).toBe(120);
    for (const x of [150, 350]) expect(sample(shape, x, 0).height).toBe(20);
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

  it("does not move the upper course of a long river when it is drawn further", () => {
    // Bug: a spacing or a second resample over the whole length, so one more point at the mouth shifted the
    // far upper course by tens of metres.
    const long: Point[] = Array.from({ length: 41 }, (_, i): Point => [i * 2500, (i % 2) * 730]);
    const before = courseFor(long, 200).points;
    // A reach as long again as the river, so anything measured over the whole length changes.
    const after = courseFor([...long, [200_000, 1234]], 200).points;
    expect(before.length).toBeGreaterThan(1000);
    expect(after.slice(0, before.length - 4)).toEqual(before.slice(0, -4));
  });

  it("runs a river's paths on from one another as one course", () => {
    // Bug: a course per path, a gap left dry, or the shared join point doubled into a segment of no length.
    const whole = courseFor(zigzag);
    const parts = compileStrokes(
      [extended("river", [zigzag.slice(0, 3), [], zigzag.slice(2)])],
      depths,
    ).courses;
    expect(parts).toEqual([whole]);
    const gapped = [
      extended("river", [
        [
          [0, 0],
          [50, 0],
        ],
        [
          [150, 0],
          [200, 0],
        ],
      ]),
    ];
    // Extend selected, somewhere else: a second channel, and no ditch dug between the two.
    expect(sample(gapped, 100, 0).height).toBe(20);
    expect(compileStrokes(gapped, depths).courses).toHaveLength(2);
  });

  const paths = (...lines: Point[][]) => [extended("river", lines)];
  const downEast = (x: number) => -x;
  const ends = (course: { points: Point[] }) => [course.points[0], course.points[course.points.length - 1]];

  it("joins a path drawn from either end of the river, whichever way it was drawn", () => {
    // Bug: only "the next path starts where the last ended" joining, so an extension upstream is a second river.
    const [course, more] = compileStrokes(paths([[100, 0], [200, 0]], [[100, 0], [0, 0]]), depths, downEast).courses;
    expect(more).toBeUndefined();
    expect(ends(course)).toEqual([[0, 0], [200, 0]]);
  });

  it("turns each separate channel downhill on its own", () => {
    // Bug: one direction decided for the whole stroke, so the second river runs uphill.
    const courses = compileStrokes(paths([[0, 0], [100, 0]], [[100, 300], [0, 300]]), depths, downEast).courses;
    expect(courses.map(ends)).toEqual([[[0, 0], [100, 0]], [[0, 300], [100, 300]]]);
  });

  it("runs a tributary into the river it was drawn onto, mouth at the junction", () => {
    // Bug: the branch chained onto the far end of the river, or flowing away from it because its foot is higher.
    const courses = compileStrokes(
      paths([[0, 0], [100, 0], [200, 0]], [[100, 0.5], [100, 200]]),
      depths,
      (x, y) => -x - y,
    ).courses;
    expect(courses.map((course) => ends(course)[1])).toEqual([[200, 0], [100, 0.5]]);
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

describe("clipping", () => {
  const row: Point[] = [0, 1, 2, 3, 4].map((x): Point => [x, 0]);

  it.each<[string, number, number[][]]>([
    ["a dry point is removed and splits the line", 2, [[0, 1], [3, 4]]],
    ["a dry midpoint breaks the segment and keeps both its ends", 2.5, [[0, 1, 2], [3, 4]]],
    ["a piece of one point is dropped", 1, [[2, 3, 4]]],
    ["a piece of one point is dropped at the far end too", 3, [[0, 1, 2]]],
  ])("%s", (_name, at, pieces) => {
    // Bug: a line drawn across dry ground, or a stray single point left behind.
    const out = clipLines([row], (x) => x === at);
    expect(out.map((piece) => piece.map(([x]) => x))).toEqual(pieces);
  });

  it("slices a course's half-widths with its points", () => {
    // Bug: every piece taking the widths from the source end.
    const course = { strokeId: "r", points: row, halfWidth: [10, 11, 12, 13, 14] };
    const out = clipCourses([course], (x) => x === 2);
    expect(out.map((piece) => [piece.strokeId, piece.halfWidth])).toEqual([
      ["r", [10, 11]],
      ["r", [13, 14]],
    ]);
  });
});

describe("a later mark over water", () => {
  const long: Point[] = [
    [0, 0],
    [400, 0],
  ];
  const across: Point[] = [
    [200, -50],
    [200, 50],
  ];
  const river = stroke("river", long);
  const over = (kind: StrokeKind) => stroke(kind, across, 30);

  it.each<StrokeKind>(["land", "high", "range"])("%s painted over a river takes the course away there", (kind) => {
    // Bug: a renderer drawing a river the DM painted over.
    const { courses, waterLines } = compileStrokes([river, over(kind)], depths);
    expect(courses.map((course) => course.strokeId)).toEqual([river.id, river.id]);
    expect(courses.flatMap((course) => course.points).filter(([x]) => Math.abs(x - 200) < 20)).toEqual([]);
    expect(waterLines).toEqual(courses.map((course) => course.points));
  });

  it.each<StrokeKind>(["forest", "clear", "water", "sea", "river"])("%s leaves the course whole", (kind) => {
    // Bug: any later stroke counted as erasing, or the probe starting dry.
    const whole = compileStrokes([river], depths).courses[0];
    expect(compileStrokes([river, over(kind)], depths).courses[0]).toEqual(whole);
  });

  it("does not let an earlier mark erase", () => {
    // Bug: the probe run through every stroke, not only the later ones.
    expect(compileStrokes([over("high"), river], depths).courses).toEqual(compileStrokes([river], depths).courses);
  });

  it("keeps a course where the water has no depth at all", () => {
    // Bug: height 0 read as dry although nothing lifted it.
    expect(compileStrokes([river], { waterDepth: 0, rise: 100 }).courses).toHaveLength(1);
  });

  it.each<StrokeKind>(["water", "sea"])("gives the drawn lines of %s, cut finer and clipped", (kind) => {
    // Bug: water missing from the lines, corners cut off by the resampling, a dab listed, or land over it ignored.
    const bend: Point[] = [
      [0, 0],
      [15, 0],
      [15, 15],
    ];
    const painted = extended(kind, [bend, [[90, 90]]]);
    const [first] = compileStrokes([painted], depths).waterLines;
    expect(compileStrokes([painted], depths).waterLines).toHaveLength(1);
    expect(first).toEqual([
      [0, 0],
      [7.5, 0],
      [15, 0],
      [15, 7.5],
      [15, 15],
    ]);
    const crossed = compileStrokes([stroke(kind, long), over("land")], depths).waterLines;
    expect(crossed).toHaveLength(2);
    expect(compileStrokes([over("land"), stroke(kind, long)], depths).waterLines).toHaveLength(1);
  });

  it("gives no water line for a mark that is not water", () => {
    // Bug: every painted path reported as something to cross.
    expect(compileStrokes([stroke("forest"), stroke("high")], depths).waterLines).toEqual([]);
  });
});

describe("cliff strokes", () => {
  // Travelling east (+x) with y south, the left hand is north: negative y is the high side.
  const east: Point[] = [
    [0, 0],
    [400, 0],
  ];
  const cliff = (path: Point[] = east, radius = 60): Stroke => extended("cliff", [path], radius);
  const at = (x: number, y: number, strokes = [cliff()]) => sample(strokes, x, y);

  it("raises the left of the line by the drop and leaves the right at the old height", () => {
    // Bug: the sign of the normal flipped, so the high ground is where the face should be.
    expect(at(200, -1).height).toBeGreaterThan(115);
    expect(at(200, 1).height).toBeGreaterThan(115);
    expect(at(200, CLIFF_FACE + 1).height).toBe(20);
    expect(at(200, -100).height).toBeGreaterThan(20);
  });

  it("puts the high ground on the north of an eastbound line and the south of a westbound one", () => {
    // Bug: the stroke's direction ignored, so both ways round drop the same side.
    expect(at(200, -40).height).toBeGreaterThan(at(200, 40).height);
    const west = [cliff([...east].reverse() as Point[])];
    expect(at(200, 40, west).height).toBeGreaterThan(at(200, -40, west).height);
    expect(at(200, -40, west).height).toBe(20);
  });

  it("fades the high ground to nothing at three radii", () => {
    // Bug: a tail that never ends, so the whole sheet is lifted.
    expect(at(200, -90).height).toBeCloseTo(70, 0);
    expect(at(200, -179).height).toBeGreaterThan(20);
    expect(at(200, -179).height).toBeLessThan(21);
    expect(at(200, -181).height).toBe(20);
  });

  it("has no effect beyond the ends and grows in along them", () => {
    // Bug: no taper, so a cliff stops with a wall of rock where it began.
    expect(at(-20, -1).height).toBe(20);
    expect(at(420, -1).height).toBe(20);
    expect(at(5, -1).height).toBeLessThan(at(60, -1).height);
    expect(at(60, -1).height).toBeCloseTo(at(340, -1).height, 6);
  });

  it("makes the face bare: clear, no cover, and only on the low side", () => {
    // Bug: houses, trees or fields are free to stand on a face when only the height changes.
    const face = at(200, 8);
    expect([face.clear, face.cover]).toEqual([1, 0]);
    expect(at(200, -8)).toEqual({ ...base(), height: at(200, -8).height });
    expect(at(200, 2 * CLIFF_FACE).clear).toBe(0.5);
  });

  it("is not water", () => {
    // Bug: a cliff counted among the water lines, so a ford is made across it.
    expect(compileStrokes([cliff()], depths).waterLines).toEqual([]);
  });

  it("keeps each path its own cliff, not joined", () => {
    // Bug: paths joined end to end, so a cliff runs between two separate edges.
    const two = extended("cliff", [east, [[0, 300], [400, 300]]]);
    expect(compileStrokes([two], depths).cliffs).toHaveLength(2);
    expect(sample([two], 200, 150).height).toBe(20);
  });

  it("is not moved by a stroke it does not touch (1-Lipschitz in the incoming height)", () => {
    // Bug: a height set rather than added, so two samples drawn closer come out further apart.
    const a = at(200, -30);
    const b = sample([cliff()], 200, -30, base(30));
    expect(b.height - a.height).toBeCloseTo(10, 9);
  });

  it("drops a cliff's crest where a later stroke floods it, and keeps the rest", () => {
    // Bug: ink draws a cliff through a lake.
    const lake = extended("water", [[[200, 0]]], 40);
    const edges = compileStrokes([cliff(), lake], depths).cliffs;
    expect(edges.length).toBeGreaterThan(1);
    for (const { points } of edges) {
      for (const [x, y] of points) expect(Math.hypot(x - 200, y)).toBeGreaterThanOrEqual(30);
    }
    expect(compileStrokes([lake, cliff()], depths).cliffs).toHaveLength(1);
  });

  it("gives the crest with no depths, and nothing for a line of one point", () => {
    // Bug: the editor's ticks need the drawn geometry, and a dab must not crash the compiler.
    expect(cliffEdges([cliff()])[0].points[0]).toEqual([0, 0]);
    expect(cliffEdges([cliff([[5, 5]])])).toEqual([]);
    expect(cliffEdges([cliff([[5, 5], [5, 5]])])).toEqual([]);
    expect(sample([cliff([[5, 5]])], 5, 5)).toEqual(base());
  });
});
