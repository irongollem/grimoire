import { describe, expect, it, vi } from "vitest";
import { testTown } from "@/mapwright/lib/ink/testTown";
import { indexTown, momentAt, TREE_STRIDE } from "@/mapwright/lib/ink/townIndex";
import { generateTown } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { townAt } from "@/mapwright/lib/town/view";
import type { TownModel } from "@/mapwright/public/town";
import type { Point, Rect } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const generated = generateTown({
  seed: 7,
  strokes: [],
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
});

const CLEAR = 20;

const touches = (points: readonly Point[], r: Rect) =>
  Math.min(...points.map((p) => p[0])) <= r.x1 &&
  Math.max(...points.map((p) => p[0])) >= r.x0 &&
  Math.min(...points.map((p) => p[1])) <= r.y1 &&
  Math.max(...points.map((p) => p[1])) >= r.y0;

/** The culled moment the slow way: the whole moment, then every box against the rectangle. */
function bruteCull(model: TownModel, t: number, rect: Rect): TownModel {
  const now = townAt(model, t);
  // Boxes are of the whole feature, unborn wings and gardens with it.
  const whole = {
    buildings: new Map(model.buildings.map((b) => [b.id, b.parts.flatMap((p) => p.ring)])),
    lots: new Map(model.lots.map((l) => [l.id, [...l.ring, ...l.frontage, ...(l.garden?.ring ?? [])]])),
  };
  const trees: number[] = [];
  const all = now.outskirts.trees;
  for (let i = 0; i < all.length; i += TREE_STRIDE) {
    const [x, y, r] = all.slice(i, i + 3);
    if (
      touches(
        [
          [x - r, y - r],
          [x + r, y + r],
        ],
        rect,
      )
    )
      trees.push(...all.slice(i, i + TREE_STRIDE));
  }
  return {
    ...now,
    buildings: now.buildings.filter((b) => touches(whole.buildings.get(b.id) ?? [], rect)),
    lots: now.lots.filter((l) => touches(whole.lots.get(l.id) ?? [], rect)),
    outskirts: {
      ...now.outskirts,
      fields: now.outskirts.fields.filter((f) => touches([...f.ring, ...f.strips.flat()], rect)),
      trees,
    },
  };
}

const counts = (m: TownModel) => [m.buildings.length, m.lots.length, m.outskirts.fields.length, m.outskirts.trees.length];

describe.each([
  ["the fixture", testTown()],
  ["a generated town", generated],
])("momentAt on %s", { timeout: 30_000 }, (_, model) => {
  const index = indexTown(model);
  const times = [bornForPopulation(90), bornForPopulation(2600), 1];

  it.each(times)("is townAt over the whole sheet at t %f", (t) => {
    // Bug: the index filtering by time differently from townAt, losing or reordering what is drawn.
    // Past the bounds: a generated town has trees a metre or so outside them.
    const { x0, y0, x1, y1 } = model.bounds;
    const all = { x0: x0 - CLEAR, y0: y0 - CLEAR, x1: x1 + CLEAR, y1: y1 + CLEAR };
    expect(momentAt(index, t, all)).toEqual(townAt(model, t));
  });

  it("keeps exactly what touches the rectangle, wherever it lies", () => {
    // Bug: a feature filed only in the cell of one corner, listed twice from two cells, or never culled.
    const { x0, y0, x1, y1 } = model.bounds;
    const whole = townAt(model, 1);
    const failed: Rect[] = [];
    let culled = 0;
    for (const size of [5, 70, 300]) {
      for (let i = 0; i < 12; i++) {
        const x = x0 + ((i * 37) % 101) * ((x1 - x0) / 101);
        const y = y0 + ((i * 53) % 97) * ((y1 - y0) / 97);
        // Every other rectangle sits near the middle, where the houses are.
        const scale = i % 2 ? 1 : 0.2;
        const rect = { x0: x * scale, y0: y * scale, x1: x * scale + size, y1: y * scale + size };
        const got = momentAt(index, 1, rect);
        if (JSON.stringify(got) !== JSON.stringify(bruteCull(model, 1, rect))) failed.push(rect);
        if (counts(got).some((n, k) => n < counts(whole)[k])) culled++;
      }
    }
    expect(failed).toEqual([]);
    expect(culled).toBeGreaterThan(0);
  });
});

describe("momentAt at the edge of a rectangle", () => {
  const index = indexTown(testTown());
  const ids = (rect: Rect) => momentAt(index, 1, rect).buildings.map((b) => b.id);

  it("keeps a house whose wall only meets the rectangle", () => {
    // Bug: a strict comparison, so a house on the margin's edge pops out. House 8 spans x 64..80, y -17..-7.
    expect(ids({ x0: 80, y0: -7, x1: 100, y1: 10 })).toEqual(["b8"]);
    expect(ids({ x0: 80.1, y0: -7, x1: 100, y1: 10 })).toEqual([]);
  });

  it("answers for a rectangle past everything filed", () => {
    // Bug: a cell number clamped or not at all, throwing or returning the border cell's houses.
    const off = momentAt(index, 1, { x0: 5000, y0: 5000, x1: 6000, y1: 6000 });
    expect(counts(off)).toEqual([0, 0, 0, 0]);
    // The rest of the town is not culled: lettering and souls read it.
    expect(off.roads).toHaveLength(2);
    expect(off.dwellingBorn).toHaveLength(8);
  });

  it("takes a town with nothing to file", () => {
    // Bug: an empty list giving an infinite grid.
    const bare = testTown();
    bare.buildings = [];
    bare.outskirts.trees = [];
    const got = momentAt(indexTown(bare), 1, bare.bounds);
    expect([got.buildings, got.outskirts.trees]).toEqual([[], []]);
  });
});
