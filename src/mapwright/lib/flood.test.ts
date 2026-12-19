import { describe, expect, it } from "vitest";
import { flood, type FloodRequest } from "@/mapwright/lib/flood";

const step: FloodRequest["relax"] = (cost) => cost + 1;

describe("flood", () => {
  it("splits the ground between two seeds, going round a barrier and never through it", () => {
    // 5 by 3; column 2 is a wall with a gap in the bottom row (cell 12).
    const wall = new Set([2, 7]);
    const result = flood({
      cols: 5,
      rows: 3,
      seeds: [
        { index: 0, cost: 0, label: 3 },
        { index: 4, cost: 0, label: 8 },
      ],
      relax: (cost, _from, to) => (wall.has(to) ? Infinity : cost + 1),
    });
    // The gap is two steps from each side; the lower parent (6 before 8) claims it.
    expect([...result.label]).toEqual([3, 3, -1, 8, 8, 3, 3, -1, 8, 8, 3, 3, 3, 8, 8]);
    expect(result.cost[2]).toBe(Infinity);
    expect(result.from[2]).toBe(-1);
    expect(result.from[0]).toBe(-1);
    expect(result.from[12]).toBe(6);
    expect(result.order).toHaveLength(13);
  });

  it("fills a pit to its spill level and orders the cells so that flow accumulates to the outlet", () => {
    // 4 by 3. The outlet is cell 4; cell 6 (height 1) is a pit behind a saddle of height 5 at cell 5.
    const height = [9, 9, 9, 9, 0, 5, 1, 9, 9, 9, 9, 9];
    const epsilon = 0.001;
    const result = flood({
      cols: 4,
      rows: 3,
      seeds: [{ index: 4, cost: height[4] }],
      relax: (cost, _from, to) => Math.max(height[to], cost + epsilon),
    });
    expect(result.cost[5]).toBe(5);
    expect(result.cost[6]).toBeCloseTo(5 + epsilon, 9);
    expect(result.from[6]).toBe(5);
    const flow = Array.from({ length: 12 }, () => 1);
    for (let i = result.order.length - 1; i >= 0; i--) {
      const at = result.order[i];
      if (result.from[at] >= 0) flow[result.from[at]] += flow[at];
    }
    expect(flow[4]).toBe(12);
  });

  it("does not wrap from the end of a row to the start of the next", () => {
    // Cells 2 and 3 are index neighbours but at opposite ends of the lattice.
    const result = flood({ cols: 3, rows: 2, seeds: [{ index: 2, cost: 0 }], relax: step });
    expect(result.cost[3]).toBe(2);
    const left = flood({ cols: 3, rows: 2, seeds: [{ index: 3, cost: 0 }], relax: step });
    expect(left.cost[2]).toBe(2);
  });

  it.each([
    ["listed low first", [0, 2]],
    ["listed high first", [2, 0]],
  ])("gives a tied cell to the seed with the lower index, %s (ties left to push order)", (_name, indices) => {
    const result = flood({
      cols: 3,
      rows: 1,
      seeds: indices.map((index) => ({ index, cost: 0, label: index })),
      relax: step,
    });
    expect([...result.order]).toEqual([0, 2, 1]);
    expect(result.from[1]).toBe(0);
    expect(result.label[1]).toBe(0);
  });

  it("takes the cheaper seed first, whatever its index", () => {
    const result = flood({
      cols: 3,
      rows: 1,
      seeds: [
        { index: 0, cost: 1, label: 1 },
        { index: 2, cost: 0, label: 2 },
      ],
      relax: step,
    });
    expect([...result.order]).toEqual([2, 0, 1]);
    expect(result.label[1]).toBe(2);
  });

  it.each([
    ["cheaper listed last", [{ index: 0, cost: 4, label: 1 }, { index: 0, cost: 2, label: 9 }], 2, 9],
    ["cheaper listed first", [{ index: 0, cost: 2, label: 9 }, { index: 0, cost: 4, label: 1 }], 2, 9],
    ["equal costs", [{ index: 0, cost: 2, label: 9 }, { index: 0, cost: 2, label: 1 }], 2, 1],
  ])("settles two seeds on one cell: %s", (_name, seeds, cost, label) => {
    const result = flood({ cols: 1, rows: 1, seeds, relax: step });
    expect([result.cost[0], result.label[0], result.order.length]).toEqual([cost, label, 1]);
  });

  it("never lets a step lower the cost (a child finalised below its parent)", () => {
    const result = flood({ cols: 3, rows: 1, seeds: [{ index: 0, cost: 5 }], relax: () => 1 });
    expect([...result.cost]).toEqual([5, 5, 5]);
  });

  it("replaces a dear first route with a cheaper one found later, and finalises the cell once", () => {
    // Straight from 0 to 4 costs 10; by way of 1 it costs 2. Column 2 is blocked, so four cells are reached.
    const result = flood({
      cols: 3,
      rows: 2,
      seeds: [{ index: 0, cost: 0 }],
      relax: (cost, from, to) => (to % 3 === 2 ? Infinity : cost + (from === 0 && to === 4 ? 10 : 1)),
    });
    expect(result.cost[4]).toBe(2);
    expect(result.from[4]).toBe(1);
    expect([...result.order]).toEqual([0, 1, 3, 4]);
  });

  it.each([
    [{ index: -1, cost: 0 }],
    [{ index: 4, cost: 0 }],
    [{ index: 1.5, cost: 0 }],
    [{ index: 0, cost: NaN }],
    [{ index: 0, cost: Infinity }],
  ])("refuses the seed %j rather than answering an empty flood", (seed) => {
    expect(() => flood({ cols: 2, rows: 2, seeds: [seed], relax: step })).toThrow("seed");
  });
});
