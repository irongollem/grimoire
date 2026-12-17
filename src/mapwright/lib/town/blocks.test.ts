import { describe, expect, it } from "vitest";
import { FIRST_BLOCKS, traceBlocks } from "@/mapwright/lib/town/blocks";
import { ringArea } from "@/mapwright/lib/town/geom";
import { NEVER, type Block, type Road } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** The tracing itself, with dates as small as the tests like. */
const trace = (roads: Road[]) => traceBlocks(roads, 0);

function road(id: string, points: Point[], born: number | number[]): Road {
  const trail = typeof born === "number" ? points.map(() => born) : born;
  const never = points.map(() => NEVER);
  return { id, way: id, kind: "street", points, since: [trail, never, never, never] };
}

function square(id: string, x: number, y: number, size: number, born: number): Road {
  return road(
    id,
    [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ],
    born,
  );
}

const alive = (blocks: Block[], t: number) => blocks.filter((b) => b.born <= t && t < b.gone);
const total = (blocks: Block[]) => blocks.reduce((sum, b) => sum + ringArea(b.ring), 0);

/** A walled field cut up over time: a street, a cross street ending on it, a dead end and a stray crossing. */
const town: Road[] = [
  square("edge", 0, 0, 200, 0.1),
  road("main", [[100, -20], [100, 90], [100, 220]], 0.3),
  road("cross", [[0, 80], [100, 80]], 0.5),
  road("spur", [[150, 0], [150, 60]], 0.6),
  road("late", [[60, 80], [60, 200]], [0.2, 0.7]),
  road("diagonal", [[90, 120], [210, 170]], 0.8),
  road("never", [[0, 150], [200, 150]], NEVER),
];

describe("traceBlocks", () => {
  it("splits two crossing loops into three faces", () => {
    // Bug: crossings that are not made nodes leave two overlapping squares.
    const blocks = trace([square("a", 0, 0, 100, 0.2), square("b", 50, 50, 100, 0.2)]);
    expect(blocks.map((b) => ringArea(b.ring)).sort((a, b) => a - b)).toEqual([2500, 7500, 7500]);
    expect(blocks.every((b) => b.born === 0.2 && b.gone === NEVER && b.parent === null)).toBe(true);
  });

  it("keeps the older loop whole as a parent until the younger one cuts it", () => {
    // Bug: a merge that stops at leaves, so the first square is missing before the second is built.
    const blocks = trace([square("a", 0, 0, 100, 0.2), square("b", 50, 50, 100, 0.5)]);
    const parent = blocks.find((b) => b.gone === 0.5);
    expect(parent && ringArea(parent.ring)).toBe(10000);
    expect(parent?.born).toBe(0.2);
    expect(blocks.filter((b) => b.parent === parent?.id)).toHaveLength(2);
    // Bug: the part outside the older square treated as a child of it.
    expect(total(alive(blocks, 0.6))).toBe(17500);
  });

  it("dates a split: the parent ends when its two children begin", () => {
    // Bug: children born with their oldest side, standing under the parent.
    const blocks = trace([square("edge", 0, 0, 100, 0.1), road("s", [[50, 0], [50, 100]], 0.5)]);
    const [parent] = blocks.filter((b) => b.parent === null);
    expect([parent.born, parent.gone, ringArea(parent.ring)]).toEqual([0.1, 0.5, 10000]);
    const children = blocks.filter((b) => b.parent === parent.id);
    expect(children.map((b) => [b.born, b.gone, ringArea(b.ring)])).toEqual([
      [0.5, NEVER, 5000],
      [0.5, NEVER, 5000],
    ]);
  });

  it("replaces a block once when several streets cut it on one date", () => {
    // Bug: streets of one date taken one at a time, leaving a parent born and gone at once.
    const blocks = trace([
      square("edge", 0, 0, 100, 0.1),
      road("v", [[50, 0], [50, 100]], 0.5),
      road("h", [[0, 50], [100, 50]], 0.5),
    ]);
    expect(blocks).toHaveLength(5);
    expect(blocks.every((b) => b.born < b.gone)).toBe(true);
  });

  it("leaves out a street that is never built", () => {
    // Bug: a never-built street still splitting the block in the history.
    const blocks = trace([square("edge", 0, 0, 100, 0.1), road("s", [[50, 0], [50, 100]], NEVER)]);
    expect(blocks).toHaveLength(1);
  });

  it("makes nothing of a dead end", () => {
    // Bug: a spur creating a second generation, or staying in the ring as a slit.
    const blocks = trace([square("edge", 0, 0, 100, 0.1), road("s", [[50, 0], [50, 60]], 0.5)]);
    expect(blocks).toHaveLength(1);
    expect([blocks[0].born, blocks[0].gone, blocks[0].parent]).toEqual([0.1, NEVER, null]);
    expect(blocks[0].ring).not.toContainEqual([50, 60]);
  });

  it("dates a segment by the later of its two ends", () => {
    // Bug: the earlier end, which closes the block before the street has got there.
    const open: Point[] = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]];
    const [block] = trace([road("a", open, [0.1, 0.1, 0.4, 0.1, 0.1])]);
    expect(block.born).toBe(0.4);
  });

  it("ignores slivers", () => {
    // Bug: a 7 by 7 gap between streets becoming a block.
    expect(trace([square("a", 0, 0, 7, 0.1)])).toEqual([]);
  });

  it("covers, at any time, the ground a trace of only the roads then built covers", () => {
    // Bug: a parent ring retraced over streets not yet built, or a child left alive beside its parent.
    const blocks = trace(town);
    for (const t of [0.1, 0.3, 0.5, 0.6, 0.7, 0.8, 1]) {
      const then = town.map((r) =>
        road(r.id, r.points, r.since[0].map((born) => (born <= t ? 0 : NEVER))),
      );
      const brute = trace(then);
      expect(alive(blocks, t)).toHaveLength(brute.length);
      expect(total(alive(blocks, t))).toBeCloseTo(total(brute), 6);
    }
    expect(total(alive(blocks, 0.1))).toBe(40000);
    expect(alive(blocks, 1).length).toBeGreaterThan(3);
  });

  it("does not depend on the order or direction the roads come in", () => {
    // Bug: ids, ring starts or crossings that follow the input order.
    const reversed = [...town].reverse().map((r) => ({
      ...r,
      points: [...r.points].reverse(),
      since: [[...r.since[0]].reverse(), r.since[1], r.since[2], r.since[3]] as Road["since"],
    }));
    const blocks = trace(town);
    expect(trace(reversed)).toEqual(blocks);
    expect(new Set(blocks.map((b) => b.id)).size).toBe(blocks.length);
  });
});

describe("traceBlocks before the town era", () => {
  it("stands no block before the town era, and puts the first ones there together, so a hamlet's tracks make none", () => {
    // Bug: a loop of tracks laid at 0.1 became a block at 0.1, a block in a hamlet.
    const loop = [square("a", 0, 0, 100, 0.1), road("s", [[50, 0], [50, 100]], 0.2)];
    const blocks = traceBlocks(loop);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) expect(block.born).toBeGreaterThanOrEqual(FIRST_BLOCKS);
  });
});
