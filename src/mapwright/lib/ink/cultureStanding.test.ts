import { describe, expect, it } from "vitest";
import { cultureHouse, cultureOwns } from "@/mapwright/lib/ink/cultureStanding";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkStanding, planTown } from "@/mapwright/lib/ink/inkMonk";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { createOpList, spyPen, type SpyPen } from "@/mapwright/lib/ink/opList";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { houseStanding } from "@/mapwright/lib/ink/standing";
import type { HouseKind, HouseSpec, Kit } from "@/mapwright/lib/ink/standingFrame";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { Box, Brush, DrawInput, Shape, WashStroke } from "@/mapwright/lib/ink/types";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { townAt } from "@/mapwright/lib/town/view";
import { NEVER, type TownModel } from "@/mapwright/public/town";
import { CULTURES, DEFAULT_MOOD, type Culture } from "@/mapwright/public/ink";
import type { Point } from "@/mapwright/public/types";

const SIZE = { width: 1600, height: 1131 };
const OTHERS = CULTURES.filter((culture) => culture !== "human");

interface Wash {
  points: number[];
  stroke: WashStroke;
}

function recordingBrush(): Brush & { washes: Wash[] } {
  const washes: Wash[] = [];
  return { washes, wash: (shape: Shape, stroke) => washes.push({ points: Array.from(shape.points), stroke }), flush: () => {} };
}

function kitOf(light: "day" | "night" = "day") {
  const pen = spyPen();
  const brush = recordingBrush();
  const windows: number[][] = [];
  const mood = moodSpec({ ...DEFAULT_MOOD, light }, HAND_SPECS.monk);
  const kit: Kit = {
    pen,
    brush,
    furniture: proceduralFurniture,
    hand: HAND_SPECS.monk,
    mood,
    seed: 5,
    lit: (x0, y0, x1, y1) => windows.push([x0, y0, x1, y1]),
  };
  return { kit, pen, brush, windows };
}

function spec(culture: Culture, over: Partial<HouseSpec> = {}): HouseSpec {
  const kind: HouseKind = "house";
  return { kind, x: 100, y: 200, size: 30, side: 1, key: 77, tone: 0.5, roof: "roof", door: 0.3, chimney: false, heavy: false, culture, ...over };
}

const pointsOf = (pen: SpyPen, brush: { washes: Wash[] }): Point[] =>
  [...pen.calls.map((c) => c.pts), ...brush.washes.map((w) => w.points)].flatMap((pts) => Array.from({ length: pts.length / 2 }, (_, i): Point => [pts[2 * i], pts[2 * i + 1]]));

const within = (box: Box, [x, y]: Point) => x >= box.x0 - 1e-3 && x <= box.x1 + 1e-3 && y >= box.y0 - 1e-3 && y <= box.y1 + 1e-3;

describe("a house of each culture in the monk's elevation", () => {
  it.each(OTHERS.flatMap((culture) => ([1, -1] as const).flatMap((side) => ([12, 30] as const).map((size) => [culture, side, size] as const))))(
    "%s facing %i at %i units stands inside the box it lifts off the ink",
    (culture, side, size) => {
      // Bug: a dome, a swept eave or a stepped block drawn past its box, so old ink beside the house showed through its wall.
      const { kit, pen, brush } = kitOf();
      const stand = houseStanding(spec(culture, { side, size, chimney: true }), "h", [0, 0]);
      stand.draw(kit);
      expect(pointsOf(pen, brush).filter((p) => !within(stand.box, p))).toEqual([]);
      expect(pen.calls.length).toBeGreaterThan(5);
    },
  );

  it.each(OTHERS)("draws %s differently from the human house of the same place and size", (culture) => {
    // Bug: the culture never reaching the drawing, so every people builds the same gable.
    const human = kitOf();
    houseStanding(spec("human"), "h", [0, 0]).draw(human.kit);
    const own = kitOf();
    houseStanding(spec(culture), "h", [0, 0]).draw(own.kit);
    expect(own.pen.calls.map((c) => c.pts)).not.toEqual(human.pen.calls.map((c) => c.pts));
  });

  it("keeps the great buildings as the human ones: a church, a keep and a mill are the town's landmarks", () => {
    // Bug: a dwarven church with a flat top, so the town has no spire to find it by.
    for (const kind of ["church", "keep", "mill"] as const) {
      expect(cultureOwns(spec("dwarven", { kind }))).toBe(false);
      const a = kitOf();
      houseStanding(spec("dwarven", { kind }), "h", [0, 0]).draw(a.kit);
      const b = kitOf();
      houseStanding(spec("human", { kind }), "h", [0, 0]).draw(b.kit);
      expect(a.pen.calls.map((c) => c.pts)).toEqual(b.pen.calls.map((c) => c.pts));
    }
    for (const kind of ["house", "farm", "hall"] as const) expect(cultureOwns(spec("elven", { kind }))).toBe(true);
    expect(cultureOwns(spec("human"))).toBe(false);
  });

  it("gives a dwarven house a flat top: nothing rises above the back corners of the slab", () => {
    // Bug: a gable apex left on a dwarven block, so it reads as a human house in grey.
    const { hull } = cultureHouse(spec("dwarven", { size: 14 }));
    const human = houseStanding(spec("human", { size: 14 }), "h", [0, 0]).erase[0];
    const top = (points: readonly Point[]) => Math.min(...points.map((p) => p[1]));
    expect(hull).toHaveLength(6);
    // The human hull's highest point is the ridge, above both eaves; the dwarven one's is the back of the slab.
    const backTop = Math.min(hull[3][1], hull[4][1]);
    expect(top(hull)).toBe(backTop);
    expect(Math.min(...human.filter((_, i) => i % 2 === 1))).toBeLessThan(hull[1][1] - spec("dwarven", { size: 14 }).size * 0.3);
  });

  it("raises a stepped block on a large dwarven house and none on a small one", () => {
    // Bug: the step dropped, so large and small houses are the same box.
    const small = cultureHouse(spec("dwarven", { size: 14 })).hull;
    const large = cultureHouse(spec("dwarven", { size: 30 })).hull;
    expect(small).toHaveLength(6);
    expect(large).toHaveLength(8);
    const { kit, pen } = kitOf();
    houseStanding(spec("dwarven", { size: 30 }), "h", [0, 0]).draw(kit);
    const closed = pen.calls.filter((c) => c.kind === "edges" && c.closed).length;
    const smallKit = kitOf();
    houseStanding(spec("dwarven", { size: 14 }), "h", [0, 0]).draw(smallKit.kit);
    expect(closed).toBeGreaterThan(smallKit.pen.calls.filter((c) => c.kind === "edges" && c.closed).length);
  });

  it("draws a dark arch for a dwarven door: a wash of shadow and strokes of ink inside it", () => {
    // Bug: the door left as a tick, so in ink alone the front is a blank wall.
    const { kit, pen, brush } = kitOf();
    houseStanding(spec("dwarven"), "h", [0, 0]).draw(kit);
    expect(brush.washes.some((w) => w.stroke.id === "standing-door" && w.stroke.pigment === "shadow")).toBe(true);
    expect(pen.calls.filter((c) => c.kind === "edges" && c.pts.length === 12 && !c.closed).length).toBeGreaterThanOrEqual(1);
  });

  it("curves the elven roof: a swept leaf outline with many points meeting in one apex", () => {
    // Bug: a straight gable under an elven name.
    const { hull } = cultureHouse(spec("elven"));
    expect(hull.length).toBeGreaterThan(10);
    const { kit, pen } = kitOf();
    houseStanding(spec("elven"), "h", [0, 0]).draw(kit);
    expect(pen.calls.some((c) => c.kind === "edges" && c.closed && c.pts.length >= 20)).toBe(true);
  });

  it("domes the halfling roof, with a round door and a round window", () => {
    // Bug: a gabled roof over round windows.
    const { hull } = cultureHouse(spec("halfling"));
    expect(hull.length).toBeGreaterThanOrEqual(12);
    const { kit, pen } = kitOf();
    houseStanding(spec("halfling"), "h", [0, 0]).draw(kit);
    const circles = pen.calls.filter((c) => c.kind === "edges" && c.closed && c.pts.length === 24);
    expect(circles.length).toBeGreaterThanOrEqual(2);
  });

  it.each(OTHERS)("puts every lit %s window on the house it lights, in a night's mood", (culture) => {
    // Bug: a window lit in the air beside a dome or a swept roof, because the walls it was placed on moved.
    const { kit, windows } = kitOf("night");
    let lit = 0;
    // A share of houses is lit by their place: the keys are tried until some are.
    for (let key = 1; key < 80; key++) {
      windows.length = 0;
      const own = cultureHouse(spec(culture, { key, size: 30 }));
      own.draw(kit);
      for (const [x0, y0, x1, y1] of windows) {
        lit++;
        for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) expect(pointInRing(own.hull, x, y)).toBe(true);
      }
    }
    expect(lit).toBeGreaterThan(5);
  });
});

function inputOf(culture: Culture, t: number, town = testTown()): DrawInput {
  const hand = HAND_SPECS.monk;
  return {
    town: townAt(town, t),
    t,
    sheet: makeSheet(TEST_VIEW, SIZE, TEST_SEED),
    hand,
    mood: moodSpec(DEFAULT_MOOD, hand),
    culture,
    decline: "none",
    pen: spyPen(),
    brush: { wash: () => {}, flush: () => {} },
    furniture: proceduralFurniture,
  };
}

describe("the monk's plan under a culture", () => {
  it.each(OTHERS)("stands and washes the same houses as the human plan does: %s changes how, never which", (culture) => {
    // Bug: a house box that follows the culture's shape, so a dome or a stepped block slides a house off a street and into the wash.
    const human = planTown(inputOf("human", 1));
    const own = planTown(inputOf(culture, 1));
    const houses = (plan: typeof human) => plan.things.filter((thing) => thing.kind === "house").map((thing) => thing.id);
    expect(houses(own)).toEqual(houses(human));
    expect(own.washed.map((b) => b.id)).toEqual(human.washed.map((b) => b.id));
    expect(own.things.filter((thing) => thing.kind === "landmark")).toHaveLength(human.things.filter((thing) => thing.kind === "landmark").length);
  });

  it.each(OTHERS)("stands no house of %s that is not born yet", (culture) => {
    // Bug: a house stood before its day because the culture's pass walked the whole model.
    const early = inputOf(culture, 0.2);
    const born = new Set(testTown().buildings.filter((b) => b.born <= 0.2).map((b) => b.id));
    const ids = planTown(early).things.filter((thing) => thing.kind === "house").map((thing) => thing.id.replace("house:", ""));
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id) => !born.has(id))).toEqual([]);
  });

  it.each(CULTURES)("draws %s twice the same", (culture) => {
    // Bug: a counter or a cache in the yard or the shape, so a redraw differs from the first drawing.
    const draw = () => {
      const input = inputOf(culture, 1);
      const list = createOpList();
      inkStanding(input, list);
      return list.layers;
    };
    expect(draw()).toEqual(draw());
  });

  /** The fixture's lots are exactly as wide as their houses, which leaves no yard beside one; these have a side yard each. */
  const roomy = (): TownModel => {
    const town = testTown();
    town.lots = town.lots.map((lot) => {
      const mid = lot.ring.reduce((sum, p) => sum + p[0], 0) / lot.ring.length;
      return { ...lot, ring: lot.ring.map(([x, y]): Point => [mid + (x - mid) * 2.2, y]) };
    });
    return town;
  };

  it("sets an elven tree or a halfling's shrubs beside houses, and none for a human or a dwarven town", () => {
    // Bug: a yard drawn for every culture, or for none.
    const yards = (culture: Culture) => planTown(inputOf(culture, 1, roomy())).things.filter((thing) => thing.id.startsWith("yard:"));
    expect(yards("elven").length).toBeGreaterThan(0);
    expect(yards("halfling").length).toBeGreaterThan(0);
    expect(yards("human")).toHaveLength(0);
    expect(yards("dwarven")).toHaveLength(0);
  });

  it("stands the town's own trees larger in an elven town, a share of them and none elsewhere", () => {
    // Bug: crownScale used by the plan and forgotten by the monk, so the elven town's trees are human height in the elevation.
    const town = testTown();
    town.outskirts.trees = Array.from({ length: 40 }, (_, i) => [-150 + 7 * i, -120 + ((i * 37) % 60), 4, 0, NEVER, 1]).flat();
    town.buildings = [];
    const heights = (culture: Culture) => planTown(inputOf(culture, 1, town)).things.filter((thing) => thing.id.startsWith("tree:")).map((thing) => thing.box.y1 - thing.box.y0);
    const human = heights("human");
    expect(human.length).toBeGreaterThan(20);
    const elven = heights("elven");
    expect(elven.reduce((s, h) => s + h, 0)).toBeGreaterThan(human.reduce((s, h) => s + h, 0) * 1.1);
    expect(heights("dwarven")).toEqual(human);
  });

  it.each(["elven", "halfling"] as const)("keeps %s yards off every house's box and every other yard's", (culture) => {
    // Bug: a tree standing over a house, so its erase lifts the wall off the ink.
    const things = planTown(inputOf(culture, 1, roomy())).things;
    const yards = things.filter((thing) => thing.id.startsWith("yard:"));
    expect(yards.length).toBeGreaterThan(0);
    const stands = things.filter((thing) => !thing.id.startsWith("yard:") && thing.kind !== "tree");
    for (const yard of yards) {
      const clash = stands.filter((o) => o.box.x0 < yard.box.x1 && o.box.x1 > yard.box.x0 && o.box.y0 < yard.box.y1 && o.box.y1 > yard.box.y0);
      expect(clash.map((o) => o.id)).toEqual([]);
    }
  });
});
