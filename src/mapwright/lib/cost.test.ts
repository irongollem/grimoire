import { describe, expect, it } from "vitest";
import { terrainCost, type CostSpec } from "@/mapwright/lib/cost";
import type { Terrain } from "@/mapwright/lib/terrain";

/** A plane rising one metre per metre eastward, under water west of x = 0, wooded south of y = 0. */
function plane(): Terrain {
  const height = (x: number) => x;
  return {
    height,
    at: (x, y) => ({ height: height(x), cover: y > 0 ? 1 : 0, clear: 0, arid: 0, frozen: 0 }),
    window: () => {
      throw new Error("unused");
    },
    residual: () => 0,
    courses: [],
  };
}

const NONE: CostSpec = { slope: 0, water: 0, cover: 0 };
const cost = (spec: Partial<CostSpec>) => terrainCost(plane(), { ...NONE, ...spec }, 1);

describe("terrainCost", () => {
  it("charges slope both ways and uphill only for climbing", () => {
    // Bug: uphill applied to descents, so a river cannot run down.
    expect(cost({ slope: 2 })(1, 0, 2, 0)).toBe(3);
    expect(cost({ slope: 2 })(2, 0, 1, 0)).toBe(3);
    expect(cost({ uphill: 5 })(1, 0, 2, 0)).toBe(6);
    expect(cost({ uphill: 5 })(2, 0, 1, 0)).toBe(1);
  });

  it("spreads a diagonal's climb over its longer run", () => {
    // Bug: a diagonal graded as a straight step, so roads shun diagonals on slopes.
    expect(cost({ slope: 1 })(1, 0, 2, 1)).toBeCloseTo(1 + 1 / Math.SQRT2, 12);
  });

  it("blocks or prices a step into water, by the spec", () => {
    // Bug: null read as free water.
    expect(cost({ water: null })(0, 0, -1, 0)).toBe(Infinity);
    expect(cost({ water: 7 })(0, 0, -1, 0)).toBe(8);
    expect(cost({ water: null })(-1, 0, 0, 0)).toBe(1);
  });

  it("charges forest where the step ends", () => {
    // Bug: the cover weight never reaching the field.
    expect(cost({ cover: 3 })(1, 0, 1, 1)).toBe(4);
    expect(cost({ cover: 3 })(1, 1, 1, 0)).toBe(1);
  });
});
