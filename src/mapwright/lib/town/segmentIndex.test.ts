import { describe, expect, it } from "vitest";
import { segmentHit } from "@/mapwright/lib/town/geom";
import { segmentIndex } from "@/mapwright/lib/town/segmentIndex";
import type { Point } from "@/mapwright/public/types";

/** A small deterministic stream of numbers in [0, 1), so a failing case can be rerun. */
function stream(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const brute = (edges: readonly [Point, Point][], a: Point, b: Point) => edges.some(([p, q]) => segmentHit(a, b, p, q) !== null);

/** Short wall-like edges scattered over a 4 km square, some of them axis-aligned or lying on cell edges. */
function barriers(next: () => number, count: number): [Point, Point][] {
  return Array.from({ length: count }, (): [Point, Point] => {
    const x = Math.round(next() * 4000);
    const y = Math.round(next() * 4000);
    const kind = Math.floor(next() * 3);
    const len = 5 + next() * 90;
    if (kind === 0) return [[x, y], [x + len, y]];
    if (kind === 1) return [[x, y], [x, y + len]];
    return [[x, y], [x + (next() - 0.5) * len, y + (next() - 0.5) * len]];
  });
}

describe("the barrier index", () => {
  it("answers every question as testing every barrier does, for lines of every length and direction", () => {
    // Bug: a segment missed by the cell walk (a line grazing a corner, a barrier on a cell's edge, a line running along an axis).
    const next = stream(1456);
    const edges = barriers(next, 1500);
    const index = segmentIndex(edges);
    let blockedCount = 0;
    for (let i = 0; i < 1500; i++) {
      const a: Point = [Math.round(next() * 4000), Math.round(next() * 4000)];
      const mode = i % 4;
      // Long lines across the sheet, short ones, level ones, upright ones and ones that start on a barrier's end.
      const b: Point =
        mode === 0 ? [Math.round(next() * 4000), Math.round(next() * 4000)]
        : mode === 1 ? [a[0] + (next() - 0.5) * 120, a[1] + (next() - 0.5) * 120]
        : mode === 2 ? [a[0] + (next() - 0.5) * 1200, a[1]]
        : [a[0], a[1] + (next() - 0.5) * 1200];
      const want = brute(edges, a, b);
      if (want) blockedCount++;
      expect(index.blocked(a, b), `${a} -> ${b}`).toBe(want);
    }
    // Both answers were given often, so the equality above is not two constants agreeing.
    expect(blockedCount).toBeGreaterThan(100);
    expect(blockedCount).toBeLessThan(1400);
  });

  it("tests a small share of the barriers a straight scan would", () => {
    // Bug: the index filing every barrier in every cell, or the walk visiting the whole grid: the cost is back.
    const next = stream(7);
    const edges = barriers(next, 6000);
    const index = segmentIndex(edges);
    const questions = 2000;
    for (let i = 0; i < questions; i++) {
      const a: Point = [next() * 4000, next() * 4000];
      index.blocked(a, [a[0] + (next() - 0.5) * 300, a[1] + (next() - 0.5) * 300]);
    }
    // A scan tests each barrier for each question unless one stops it; stopping early is no help to a line that is free.
    expect(index.tests()).toBeLessThan(0.02 * edges.length * questions);
  });
});
