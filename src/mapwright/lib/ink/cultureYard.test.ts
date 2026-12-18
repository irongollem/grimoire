import { describe, expect, it } from "vitest";
import { culturePart } from "@/mapwright/lib/ink/cultureBuildings";
import { house, plan, rect, townWith, SIZE } from "@/mapwright/lib/ink/cultureTestKit";
import { WALL_CLEAR, takenGround, yardSpot } from "@/mapwright/lib/ink/cultureYard";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkRoofs } from "@/mapwright/lib/ink/inkRoofs";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { nullBrush } from "@/mapwright/lib/ink/brush";
import { createOpList, spyPen } from "@/mapwright/lib/ink/opList";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { Furniture } from "@/mapwright/lib/ink/types";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { DEFAULT_MOOD, type Culture } from "@/mapwright/public/ink";
import { NEVER, ROAD_WIDTHS, type Building, type TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** A town with a single house and a road of its own on each side of it, so no free ground is left beside it. */
function walled(): { town: TownModel; building: Building } {
  const building = house("b1", rect(0, 0, 10, 6));
  const town = townWith(building);
  const road = (id: string, a: Point, b: Point) => ({ id, way: id, kind: "street" as const, points: [a, b], since: [[0, 0], [0, 0], [0, 0], [NEVER, NEVER]] as [number[], number[], number[], number[]] });
  town.roads = [road("n", [-30, -5.5], [40, -5.5]), road("s", [-30, 11.5], [40, 11.5]), road("w", [-5.5, -30], [-5.5, 40]), road("e", [15.5, -30], [15.5, 40])];
  town.water = [];
  town.squares = [];
  return { town, building };
}

describe("the ground a yard needs", () => {
  const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);

  it("finds free ground beside a house in the open", () => {
    // Bug: every candidate refused, so the culture's yards never appear (positive control for the guards below).
    const building = house("b1", rect(0, 0, 10, 6));
    const town = townWith(building);
    town.roads = [];
    town.water = [];
    town.squares = [];
    expect(yardSpot(building, TEST_SEED, 2, takenGround(town, 1, sheet))).not.toBeNull();
  });

  it("finds none when a road runs along every side", () => {
    // Bug: a tree planted in the street, where the carts go.
    const { town, building } = walled();
    expect(yardSpot(building, TEST_SEED, 2, takenGround(town, 1, sheet))).toBeNull();
  });

  it("keeps a disc off a road whether the road runs under its middle or only under its rim", () => {
    // Bug: a tree in the street, where only the disc's middle (a road end) or only its edge (a road beside it) is on the road.
    const town = townWith(house("b1", rect(0, 0, 10, 6)));
    town.water = [];
    town.squares = [];
    const road = (a: Point, b: Point) => ({ id: "r", way: "r", kind: "street" as const, points: [a, b], since: [[0, 0], [0, 0], [0, 0], [NEVER, NEVER]] as [number[], number[], number[], number[]] });
    town.roads = [road([40, 40], [41, 40])];
    expect(takenGround(town, 1, sheet).free(40.5, 40, 0.3)).toBe(false);
    expect(takenGround(town, 1, sheet).free(80, 80, 0.3)).toBe(true);
    town.roads = [road([40, 40], [40.2, 40])];
    expect(takenGround(town, 1, sheet).free(40.1, 40, 6)).toBe(false);
    const half = ROAD_WIDTHS[2] / 2;
    town.roads = [road([-100, 40], [100, 40])];
    expect(takenGround(town, 1, sheet).free(0, 40 + half + 2.5, 4)).toBe(false);
    expect(takenGround(town, 1, sheet).free(0, 40 + half + 2.5, 1)).toBe(true);
  });

  it("finds none when a neighbouring house stands on every side, and none is a house that is not yet born", () => {
    // Bug: a yard over a neighbour's wall; or a not-yet-built neighbour keeping the ground empty.
    const building = house("b1", rect(0, 0, 10, 6));
    const around = [rect(-6, -3, -1, 9), rect(11, -3, 16, 9), rect(-3, -6, 13, -1), rect(-3, 7, 13, 12)];
    const town = townWith(building, ...around.map((ring, i) => house(`n${i}`, ring)));
    town.roads = [];
    town.water = [];
    town.squares = [];
    expect(yardSpot(building, TEST_SEED, 2, takenGround(town, 1, sheet))).toBeNull();
    const later = townWith(building, ...around.map((ring, i) => house(`n${i}`, ring, 0.9)));
    later.roads = [];
    later.water = [];
    later.squares = [];
    expect(yardSpot(building, TEST_SEED, 2, takenGround(later, 0.5, sheet))).not.toBeNull();
  });

  it("finds none in water or in a square", () => {
    // Bug: a tree standing in the river or in the market place.
    const building = house("b1", rect(0, 0, 10, 6));
    const big = rect(-40, -40, 50, 46);
    const wet = townWith(building);
    wet.roads = [];
    wet.squares = [];
    wet.water = [{ ...testTown().water[0], area: [[...big, big[0]]] }];
    expect(yardSpot(building, TEST_SEED, 2, takenGround(wet, 1, sheet))).toBeNull();
    const market = townWith(building);
    market.roads = [];
    market.water = [];
    market.squares = [{ id: "sq", stages: [{ born: 0, kind: "market", ring: big }] } as unknown as TownModel["squares"][number]];
    expect(yardSpot(building, TEST_SEED, 2, takenGround(market, 1, sheet))).toBeNull();
  });

  it("gives the same spot to the same house, whatever order the town lists its houses in", () => {
    // Bug: a spot drawn from a counter, so a redraw of a grown town moves every tree.
    const town = testTown();
    const spots = (buildings: Building[]) => buildings.map((b) => yardSpot(b, TEST_SEED, 2, takenGround({ ...town, buildings }, 1, sheet)));
    const forward = spots(town.buildings);
    const backward = spots([...town.buildings].reverse()).reverse();
    expect(backward).toEqual(forward);
    expect(forward.filter((s) => s !== null).length).toBeGreaterThan(2);
  });
});

describe("what grows beside the houses", () => {
  /** Where the yard's marks fall, as metres, read from the pen and the disc batches. */
  function marks(culture: Culture, town = testTown(), t = 1) {
    const trees: Point[] = [];
    const furniture: Furniture = { ...proceduralFurniture, tree: (_pen, _brush, x, y) => trees.push([x, y]) };
    const { spy, list, sheet } = plan(culture, { town, t, furniture });
    const metres = (x: number, y: number): Point => [(x - sheet.width / 2) / sheet.k + sheet.view.cx, (y - sheet.height / 2) / sheet.k + sheet.view.cy];
    const patches = spy.calls.filter((c) => c.stroke.id === "garden-patch").map((c) => {
      let [sx, sy] = [0, 0];
      for (let i = 0; i < c.pts.length; i += 2) {
        sx += c.pts[i];
        sy += c.pts[i + 1];
      }
      return metres(sx / (c.pts.length / 2), sy / (c.pts.length / 2));
    });
    const shrubs = list.layers.ink.flatMap((op) => (op.t === "discs" && op.outline ? Array.from({ length: op.xyr.length / 3 }, (_, i) => metres(op.xyr[3 * i], op.xyr[3 * i + 1])) : []));
    return { trees: trees.map(([x, y]) => metres(x, y)), patches, shrubs };
  }

  const roadGap = (town: TownModel, [x, y]: Point) =>
    Math.min(...town.roads.flatMap((road) => road.points.slice(1).map((p, i) => nearestOnSegment(road.points[i], p, x, y).distance - ROAD_WIDTHS[2] / 2)));
  const insideAny = (town: TownModel, [x, y]: Point) => town.buildings.some((b) => b.parts.some((part) => pointInRing(part.ring, x, y)));

  it("sets small trees beside a share of an elven town's houses, none in a human or dwarven one", () => {
    // Bug: yards for every culture, or for none.
    const baseline = marks("human").trees.length;
    expect(marks("elven").trees.length).toBeGreaterThan(baseline);
    expect(marks("dwarven").trees.length).toBe(baseline);
    expect(marks("halfling").trees.length).toBe(baseline);
  });

  it("makes garden patches and shrubs beside a halfling town's houses, none elsewhere", () => {
    // Bug: the halfling's garden green missing from the ink, so in ink-only paint the cottages stand on bare ground.
    const halfling = marks("halfling");
    expect(halfling.patches.length).toBeGreaterThan(1);
    expect(halfling.shrubs.length).toBeGreaterThan(2);
    for (const culture of ["human", "dwarven", "elven"] as const) expect(marks(culture).patches).toHaveLength(0);
  });

  it.each(["elven", "halfling"] as const)("keeps every %s yard off the roads and out of the houses", (culture) => {
    // Bug: a garden laid across the high street, or a tree over a roof.
    const town = testTown();
    const { trees, patches, shrubs } = marks(culture, town);
    const spots = culture === "elven" ? trees.slice(-marks("human", town).trees.length - 1) : [...patches, ...shrubs];
    const own = culture === "elven" ? trees.filter((p) => !marks("human", town).trees.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6)) : spots;
    expect(own.length).toBeGreaterThan(1);
    for (const spot of own) {
      expect(roadGap(town, spot)).toBeGreaterThan(0);
      expect(insideAny(town, spot)).toBe(false);
    }
  });

  it.each(["elven", "halfling"] as const)("marks no yard beside a house that is not born at t, even when the model was not cut", (culture) => {
    // Bug: a garden beside a house that is not there yet, because the pass walked the whole model.
    const town = testTown();
    const late = marks(culture, { ...town, buildings: town.buildings.map((b) => ({ ...b, born: 0.9 })) }, 0.2);
    expect(late.patches).toHaveLength(0);
    expect(late.shrubs).toHaveLength(0);
    expect(late.trees.length).toBe(marks("human", { ...town, buildings: town.buildings.map((b) => ({ ...b, born: 0.9 })) }, 0.2).trees.length);
  });

  it("leaves a hut under four units unrounded and rounds one of four", () => {
    // Bug: rounding every hut, so a halfling village seen from a height is all corner arcs a pixel across.
    const ring = rect(0, 0, 3, 2);
    expect(culturePart("halfling", { ring, ridge: [[0, 1], [3, 1]] }, 2).ring).toEqual(ring);
    expect(culturePart("halfling", { ring, ridge: [[0, 1], [3, 1]] }, 4).ring.length).toBeGreaterThan(4);
  });

  it("places no yard from a city's height, where a house is a few units across", () => {
    // Bug: finding free ground for thousands of specks, which is what made a 20,000-soul town slow.
    const sheet = makeSheet({ cx: 0, cy: 0, width: 1500 }, SIZE, TEST_SEED);
    expect(sheet.k).toBeLessThan(1.3);
    const furniture: Furniture = { ...proceduralFurniture, tree: () => {
      throw new Error("a yard tree at a city's height");
    } };
    const town = testTown();
    town.outskirts.trees = [];
    const spy = spyPen();
    const list = createOpList();
    const drawn = (culture: Culture) => {
      const ops = createOpList();
      inkRoofs({ town, t: 1, sheet, hand: HAND_SPECS.surveyor, mood: moodSpec(DEFAULT_MOOD, HAND_SPECS.surveyor), culture, decline: "none", pen: spyPen(), brush: nullBrush, furniture, quality: "final" }, ops);
      return ops.layers.ink.filter((op) => op.t === "discs").length;
    };
    expect(drawn("elven")).toBe(drawn("dwarven"));
    expect(() => inkRoofs({ town, t: 1, sheet, hand: HAND_SPECS.surveyor, mood: moodSpec(DEFAULT_MOOD, HAND_SPECS.surveyor), culture: "elven", decline: "none", pen: spy, brush: nullBrush, furniture, quality: "final" }, list)).not.toThrow();
  });
});

describe("the walls a yard keeps clear of", () => {
  const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
  const walled = (born = 0) => {
    const building = house("b1", rect(0, 20, 10, 26));
    const town = townWith(building);
    town.roads = [];
    town.water = [];
    town.squares = [];
    town.walls = [{ id: "w0", ring: 0, kind: "stone", born, runs: [[[-60, 0], [0, 0], [60, 0]]], gates: [], towers: [] }];
    return { town, building };
  };

  it("keeps a disc off a wall's band, whether the line runs under its middle or only near its rim", () => {
    // Bug: a halfling's garden laid across the town wall, as the ground was only roads, water and houses.
    const { town } = walled();
    const taken = takenGround(town, 1, sheet);
    expect(taken.free(10, 0, 2)).toBe(false);
    expect(taken.free(10, 7, 2)).toBe(false);
    expect(taken.free(10, 12, 2)).toBe(true);
    // Not yet built: the same ground is free.
    expect(takenGround(walled(0.9).town, 0.5, sheet).free(10, 0, 2)).toBe(true);
  });

  it("lays no garden of a halfling's over a wall, in the plan", () => {
    // Bug: as above, through the whole drawing: every garden's centre is a band's width from the wall.
    const { town } = walled();
    town.buildings = Array.from({ length: 7 }, (_, i) => house(`b${i}`, rect(i * 14 - 48, 8, i * 14 - 40, 13)));
    const { spy, sheet: s } = plan("halfling", { town, view: { cx: 0, cy: 6, width: 200 } });
    const patches = spy.calls.filter((c) => c.stroke.id === "garden-patch");
    expect(patches.length).toBeGreaterThan(1);
    for (const c of patches) {
      const n = c.pts.length / 2;
      let sy = 0;
      for (let i = 1; i < c.pts.length; i += 2) sy += c.pts[i];
      const y = (sy / n - s.height / 2) / s.k + 6;
      expect(Math.abs(y)).toBeGreaterThan(WALL_CLEAR);
    }
  });
});

describe("a yard in the house's own lot", () => {
  const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);

  it("is set inside the lot the house stands in, where the open ground beside it is a neighbour's", () => {
    // Bug: a tree or a garden set on the next lot, because the spot was only free ground beside the house.
    const building = house("b1", rect(0, 0, 10, 6));
    const town = townWith(building);
    town.roads = [];
    town.water = [];
    town.squares = [];
    const lot = { id: "lot-b1", born: 0, ring: rect(-1, -1, 11, 14), frontage: [[-1, -1], [11, -1]] as [Point, Point], road: "r", block: null, ward: null, garden: null };
    const taken = takenGround(town, 1, sheet);
    const found = new Set<string>();
    for (let seed = 1; seed < 60; seed++) {
      const spot = yardSpot(building, seed, 1.5, taken, 0, lot);
      expect(spot).not.toBeNull();
      expect(pointInRing(lot.ring, spot![0], spot![1])).toBe(true);
      found.add(spot!.map((v) => Math.round(v)).join(","));
    }
    expect(found.size).toBeGreaterThan(1);
    // The same house with no lot takes ground the lot would refuse (positive control).
    const outside = Array.from({ length: 60 }, (_, seed) => yardSpot(building, seed + 1, 1.5, taken)).filter((p) => p && !pointInRing(lot.ring, p[0], p[1]));
    expect(outside.length).toBeGreaterThan(0);
  });
});
