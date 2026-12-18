import { describe, expect, it } from "vitest";
import {
  bridgeRefusal,
  featureAt,
  fitDrawn,
  refusalOf,
  vertexAt,
  withFeature,
  withoutFeature,
  type DrawnFeature,
  type WaterAreas,
} from "@/mapwright/lib/draw/drawnEdit";
import { parseDrawn } from "@/mapwright/public/drawnShape";
import type { Drawn, Point } from "@/mapwright/public/types";

/** A river 40 m wide running north to south along x = 0. */
const river: WaterAreas = [[[[-20, -500], [20, -500], [20, 500], [-20, 500], [-20, -500]]]];

const road = (id: string, points: Point[] = [[0, 0], [10, 0]]): DrawnFeature => ({ type: "road", id, class: "street", points });
const district = (ring: Point[], name = "Docks"): DrawnFeature => ({ type: "district", id: "d", name, ring });
const square: Point[] = [[0, 0], [100, 0], [100, 100], [0, 100]];
const line = (n: number): Point[] => Array.from({ length: n }, (_, i): Point => [i, 0]);

describe("bridgeRefusal", () => {
  it.each([
    ["across the river", [-30, 0], [30, 0], null],
    ["with an end in the water", [0, 0], [30, 0], "bridgeBank"],
    ["on dry ground beside it", [40, 0], [90, 0], "bridgeDry"],
    ["at the longest span", [-200, 0], [200, 0], null],
    ["a metre past it", [-200, 0], [201, 0], "bridgeSpan"],
    ["with both ends on one spot", [30, 0], [30, 0], "tooShort"],
  ] as const)("%s", (_, from, to, want) => {
    expect(bridgeRefusal(from as unknown as Point, to as unknown as Point, river)).toBe(want);
  });
});

describe("refusalOf", () => {
  it.each([
    ["a district with a blank name", district(square, "  "), "noName"],
    ["a ring of two points", district(square.slice(0, 2)), "tooFew"],
    ["a road of one point", road("a", [[0, 0]]), "tooFew"],
    ["a road going nowhere", road("a", [[3, 3], [3, 3]]), "tooShort"],
    ["a line past the point limit", road("a", line(501)), "tooManyPoints"],
    ["a line at the point limit", road("a", line(500)), null],
  ])("%s", (_, feature, want) => {
    expect(refusalOf(feature as DrawnFeature, undefined, [])).toBe(want);
  });

  const sixtyFour: Drawn = {
    roads: Array.from({ length: 64 }, (_, i) => ({ id: `r${i}`, class: "lane", points: [[0, 0], [1, 1]] })),
    walls: [],
    bridges: [],
    districts: [],
  };

  it("says a kind is full at its limit, and still lets one of them be changed", () => {
    expect(refusalOf(road("new"), sixtyFour, [])).toBe("fullKind");
    expect(refusalOf(road("r5"), sixtyFour, [])).toBeNull();
  });

  it("counts the point budget over every kind, so nothing the parser would drop is saved", () => {
    // 8 lines of 500 points are the whole 4000.
    const full: Drawn = {
      roads: Array.from({ length: 8 }, (_, i) => ({ id: `r${i}`, class: "lane", points: line(500) })),
      walls: [],
      bridges: [],
      districts: [],
    };
    expect(refusalOf(district(square), full, [])).toBe("fullPoints");
    expect(refusalOf(road("r0", line(500)), full, [])).toBeNull();
  });
});

describe("withFeature and withoutFeature", () => {
  it("writes what the recipe's parser reads back, and nothing at all when the last is taken away", () => {
    const one = withFeature(withFeature(undefined, road("a")), district(square))!;
    expect(parseDrawn(one)).toEqual(one);
    expect(one.roads[0]).not.toHaveProperty("type");
    const two = withoutFeature(one, road("a"))!;
    expect(two.districts).toHaveLength(1);
    expect(withoutFeature(two, district(square))).toBeUndefined();
  });

  it("changes a feature where it stands", () => {
    const two = withFeature(withFeature(undefined, road("a")), road("b"))!;
    const next = withFeature(two, road("a", [[5, 5], [6, 6]]))!;
    expect(next.roads.map((r) => r.id)).toEqual(["a", "b"]);
    expect(next.roads[0].points[0]).toEqual([5, 5]);
  });
});

describe("finding what a tap lands on", () => {
  const drawn = withFeature(withFeature(undefined, district(square)), road("a", [[0, 50], [200, 50]]))!;

  it("takes a district by its edge and leaves the ground inside free", () => {
    expect(featureAt(drawn, [99, 20], 3)?.type).toBe("district");
    // The closing edge counts too.
    expect(featureAt(drawn, [1, 80], 3)?.type).toBe("district");
    expect(featureAt(drawn, [50, 20], 3)).toBeNull();
  });

  it("takes the road over the district where they cross", () => {
    expect(featureAt(drawn, [100, 50], 3)?.type).toBe("road");
  });

  it("takes the nearest point of the chosen thing, or none", () => {
    expect(vertexAt(road("a", [[0, 0], [4, 0]]), [3, 0], 5)).toBe(1);
    expect(vertexAt(road("a"), [30, 30], 5)).toBe(-1);
  });
});

describe("fitDrawn", () => {
  it("keeps a freehand line within one feature's points however long the drag", () => {
    const zigzag = Array.from({ length: 3000 }, (_, i): Point => [i * 4, i % 2 ? 6 : 0]);
    expect(fitDrawn(zigzag, 1).length).toBeLessThanOrEqual(500);
    expect(fitDrawn(zigzag, 1).length).toBeGreaterThan(1);
  });

  it("drops the doubled points rounding would leave", () => {
    expect(fitDrawn([[0, 0], [0.01, 0.01]], 1)).toEqual([[0, 0]]);
  });
});
