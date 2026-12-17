import { describe, expect, it } from "vitest";
import { HAND_SPECS, type HandSpec } from "@/mapwright/lib/ink/hands";
import { createOpList, subpathsOf } from "@/mapwright/lib/ink/opList";
import { createPen, maxWander, nullPen } from "@/mapwright/lib/ink/pen";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import type { Op, Pen, PenStroke } from "@/mapwright/lib/ink/types";

const sheet = makeSheet({ cx: 0, cy: 0, width: 640 }, { width: 1600, height: 1131 }, 7);
const { surveyor, quill } = HAND_SPECS;
const dry: HandSpec = { ...quill, blot: 0 };
const ink = (key: number, more: Partial<PenStroke> = {}): PenStroke => ({ id: "s", weight: 2, key, ...more });
const LONG = [100, 100, 500, 100];

function drawn(hand: HandSpec, use: (pen: Pen) => void): Op[] {
  const pen = createPen(hand, sheet);
  const list = createOpList();
  use(pen);
  pen.flush(list, "ink");
  return list.layers.ink;
}

/** Every subpath of every op, as x,y points. */
const paths = (ops: Op[]) =>
  ops.flatMap((op) => {
    if (op.t !== "fill" && op.t !== "stroke") return [];
    return subpathsOf(op.shape).map((sub) =>
      Array.from({ length: sub.length / 2 }, (_, i) => [sub[2 * i], sub[2 * i + 1]] as const),
    );
  });

/** The height of a ribbon along a level stroke, near `x`. */
function thickness(ops: Op[], x: number): number {
  const ys = paths(ops)
    .flat()
    .filter(([px]) => Math.abs(px - x) < 2)
    .map(([, y]) => y);
  return Math.max(...ys) - Math.min(...ys);
}

describe("the quill", () => {
  it("swells and wavers without leaving its path", () => {
    // Bug: a plain rectangle of one width, or a wander that grows past what callers allow for.
    const ops = drawn(dry, (pen) => pen.line(LONG, false, ink(3)));
    const width = sheet.weight(2) * quill.weightScale[2];
    const reach = maxWander(quill) + (width * (0.6 + 0.55 + 0.4)) / 2;
    const points = paths(ops).flat();
    for (const [x, y] of points) {
      expect(Math.abs(y - 100)).toBeLessThanOrEqual(reach);
      expect(x).toBeGreaterThanOrEqual(100 - reach);
      expect(x).toBeLessThanOrEqual(500 + reach);
    }
    const widths = [150, 200, 250, 300, 350].map((x) => thickness(ops, x));
    expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(width * 0.05);
    // Bug: the attack or the tail lost.
    expect(thickness(ops, 101)).toBeGreaterThan(thickness(ops, 498) * 1.5);
  });

  it("draws a key the same way whatever was drawn before it", () => {
    // Bug: a running counter, so every redraw or a new house reshapes the strokes after it.
    const alone = paths(drawn(quill, (pen) => pen.line(LONG, false, ink(11))));
    const after = paths(
      drawn(quill, (pen) => {
        pen.line([0, 0, 50, 50], false, ink(4));
        pen.line(LONG, false, ink(11));
      }),
    );
    expect(after.slice(-alone.length)).toEqual(alone);
    expect(paths(drawn(quill, (pen) => pen.line(LONG, false, ink(12))))).not.toEqual(alone);
  });

  it("runs dry only where the stroke allows it", () => {
    // Bug: every line breaks (walls with holes), or none ever does.
    const count = (breaks: boolean) =>
      paths(drawn(dry, (pen) => { for (let key = 0; key < 40; key++) pen.line(LONG, false, ink(key, { breaks })); })).length;
    expect(count(false)).toBe(40);
    expect(count(true)).toBeGreaterThan(40);
  });

  it("winds every outline and blot the same way", () => {
    // Bug: a blot or a return stroke wound backwards cuts a hole where it overlaps, under the nonzero rule.
    const ops = drawn({ ...quill, blot: 1 }, (pen) => {
      pen.line(LONG, false, ink(1));
      pen.line([500, 300, 100, 120], false, ink(2));
      pen.edges([0, 0, 40, 0, 40, 40, 0, 40], true, ink(3));
    });
    expect(ops).toHaveLength(1);
    expect(paths(ops).length).toBeGreaterThanOrEqual(12);
    for (const path of paths(ops)) {
      const area = path.reduce((sum, [x, y], i) => {
        const [nx, ny] = path[(i + 1) % path.length];
        return sum + x * ny - nx * y;
      }, 0);
      expect(area).toBeLessThan(0);
    }
  });

  it("never blots a short stroke, where a blot reads as a square stuck on a corner", () => {
    // Bug: house edges each starting with a blot.
    const blotted = (length: number) =>
      Array.from({ length: 60 }, (_, key) => drawn(quill, (pen) => pen.tick(0, 0, length, 0, ink(key)))).filter(
        (ops) => ops.some((op) => op.t === "fill" && op.shape.starts.length > 1),
      ).length;
    expect(blotted(10)).toBe(0);
    expect(blotted(200)).toBeGreaterThan(0);
  });

  it("runs each edge past its corners", () => {
    // Bug: edges that stop on the corner, so buildings come out square.
    const ops = drawn(dry, (pen) => pen.edges([100, 100, 160, 100, 160, 160, 100, 160], true, ink(5)));
    const top = paths(ops)[0].map(([x]) => x);
    expect(paths(ops)).toHaveLength(4);
    expect(Math.min(...top)).toBeLessThan(100);
    expect(Math.max(...top)).toBeGreaterThan(160);
  });

  it("cuts dashes into separate strokes", () => {
    // Bug: a dash pattern ignored by the filled pen, drawing a trail as a solid line.
    const pieces = paths(drawn(dry, (pen) => pen.line(LONG, false, ink(6, { dash: [20, 30] }))));
    expect(pieces).toHaveLength(8);
    for (const piece of pieces) {
      const xs = piece.map(([x]) => x);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(25);
    }
  });
});

describe("the ruled pen", () => {
  it("batches a style into one stroke of one width", () => {
    // Bug: an op per call (fifty thousand in a city), or two styles merged into one width.
    const ops = drawn(surveyor, (pen) => {
      for (let key = 0; key < 20; key++) pen.tick(0, key * 5, 30, key * 5, ink(key));
      pen.tick(0, 200, 30, 200, ink(99, { weight: 3 }));
    });
    expect(ops.map((op) => (op.t === "stroke" ? [op.width, op.shape.starts.length] : op.t))).toEqual([
      [sheet.weight(2), 20],
      [sheet.weight(3), 1],
    ]);
  });

  it("leaves out exactly the skipped edges", () => {
    // Bug: a party wall drawn anyway, or the run across a ring's seam losing or doubling an edge.
    const square = [0, 0, 10, 0, 10, 10, 0, 10];
    const segments = (skip?: boolean[]) =>
      paths(drawn(surveyor, (pen) => pen.edges(square, true, ink(1), skip))).flatMap((path) =>
        path.slice(1).map((to, i) => `${path[i].join()}>${to.join()}`),
      );
    expect(segments([false, true, false, false]).sort()).toEqual(["0,0>10,0", "0,10>0,0", "10,10>0,10"]);
    expect(paths(drawn(surveyor, (pen) => pen.edges(square, true, ink(1), [false, true, false, false])))).toHaveLength(1);
    const [whole] = drawn(surveyor, (pen) => pen.edges(square, true, ink(1)));
    expect(whole.t === "stroke" && whole.shape.closed).toBe(true);
  });
});

describe("either pen", () => {
  it.each([surveyor, dry])("thins a tapered stroke toward its end ($id)", (hand) => {
    // Bug: relief hachures drawn as stubble of one width.
    const ops = drawn(hand, (pen) => pen.line(LONG, false, ink(8, { taper: true })));
    expect(thickness(ops, 101)).toBeGreaterThan(thickness(ops, 499) * 2);
  });

  it("stamps a dotted stroke at the hand's spacing", () => {
    // Bug: "dots" read as a dash pattern, or dots bunched at each vertex of a bent trail.
    const [op] = drawn(quill, (pen) => pen.line([0, 0, 5, 0, 32, 0], false, ink(9, { dash: "dots" })));
    const xs = op.t === "discs" ? Array.from(op.xyr).filter((_, i) => i % 3 === 0) : [];
    expect(xs).toHaveLength(11);
    xs.forEach((x, i) => expect(x).toBeCloseTo(i * 3.2, 4));
  });

  it("emits a batch once", () => {
    // Bug: batches kept after a flush, inking everything again at the next painter's boundary.
    const pen = createPen(quill, sheet);
    const list = createOpList();
    pen.line(LONG, false, ink(1));
    pen.flush(list, "ink");
    pen.flush(list, "ink");
    nullPen.line(LONG, false, ink(1));
    nullPen.flush(list, "ink");
    expect(list.layers.ink).toHaveLength(1);
  });
});
