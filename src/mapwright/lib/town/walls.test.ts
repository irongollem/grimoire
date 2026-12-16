import { describe, expect, it } from "vitest";
import { tune } from "@/mapwright/lib/town/params";
import { makeFrame } from "@/mapwright/lib/town/site";
import type { Corridor, Frame, Ground, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { testGround } from "@/mapwright/lib/town/testGround";
import { contourWalls, gateWalls } from "@/mapwright/lib/town/walls";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const SEEDS = [1, 42, 1456, 31337];
const RIVER = { y: 0, halfWidth: 10 };

function wallsOn(ground: Ground, over: Partial<TownRecipe> = {}) {
  const recipe: TownRecipe = {
    seed: 1456,
    strokes: [],
    pins: [{ id: "m", kind: "market", x: 0, y: -95 }],
    population: 1000,
    order: null,
    sprawl: 0.5,
    fortification: 1,
    greenery: 0.5,
    locks: [],
    ...over,
  };
  const tuning = tune(recipe);
  const frame = makeFrame({ recipe, ground, tuning });
  return contourWalls({ seed: recipe.seed, tuning, ground, frame });
}

describe("contourWalls", () => {
  it("draws the same line however fortified the town is, and only adds the outer ring", () => {
    // Bug: fortification moving a wall that was already standing.
    const low = wallsOn(testGround(), { fortification: 0.39 });
    const high = wallsOn(testGround(), { fortification: 0.41 });
    expect(low.map((c) => c.ring)).toEqual([0]);
    expect(high.map((c) => c.ring)).toEqual([0, 1]);
    expect(high[0].runs).toEqual(low[0].runs);
    expect(high[0].born).toBeCloseTo(0.68 - 0.36 * 0.41, 9);
    expect(wallsOn(testGround(), { fortification: 0 })).toEqual([]);
  });

  it("closes a ring that nothing interrupts", () => {
    // Bug: a gap where the last ray meets the first.
    for (const { runs } of wallsOn(testGround())) {
      expect(runs).toHaveLength(1);
      expect(runs[0][runs[0].length - 1]).toEqual(runs[0][0]);
    }
  });

  it("stays on the town's bank and 5 m out of the water", () => {
    // Bug: a wall marching across the river, or jittered into it.
    const ground = testGround({ river: RIVER });
    for (const seed of SEEDS) {
      const corridors = wallsOn(ground, { seed });
      const points = corridors.flatMap((c) => c.runs.flat());
      expect(points.length).toBeGreaterThan(20);
      expect(points.filter(([, y]) => y > -15)).toEqual([]);
    }
  });

  /** A town whose edge is a true circle, so the water can be laid right along the wall. */
  function roundWall(dry: (metres: number) => boolean): Point[] {
    const ground: Ground = { ...testGround(), waterGap: (x, y) => (dry(Math.hypot(x, y)) ? 100 : 0) };
    const frame: Frame = {
      centre: [0, 0],
      crossing: null,
      tan: [1, 0],
      nrm: [0, -1],
      side: 1,
      sBase: (x, y) => Math.hypot(x, y) / 500,
      sAt: (x, y) => Math.hypot(x, y) / 500,
    };
    const tuning = { order: null, spread: 1, gapScale: 1, wallBorn: [0.4, null] as [number, null], greenery: 0.5 };
    return contourWalls({ seed: 1456, tuning, ground, frame })[0].runs.flat();
  }

  it("does not let the jitter push a vertex into water", () => {
    // Bug: points checked before the jitter only.
    const radius = Math.hypot(...roundWall(() => true)[0]);
    const points = roundWall((metres) => metres <= radius + 0.5);
    expect(points.length).toBeGreaterThan(20);
    expect(points.filter((p) => Math.hypot(...p) > radius + 0.5)).toEqual([]);
  });

  it("drops a resampled point that falls in water between two dry ones", () => {
    // Bug: a chord between two rays cutting across an inlet. Chords dip 0.1 m inside the circle.
    const radius = Math.hypot(...roundWall(() => true)[0]);
    const points = roundWall((metres) => metres >= radius - 0.03);
    expect(points.length).toBeGreaterThan(2);
    expect(points.filter((p) => Math.hypot(...p) < radius - 0.03)).toEqual([]);
  });

  it("keeps a run over the first ray in one piece", () => {
    // Bug: a wall open to the west cut in two again due east.
    const ground: Ground = { ...testGround(), waterGap: (x) => (x < 0 ? 0 : 100) };
    expect(wallsOn(ground)[0].runs).toHaveLength(1);
  });

  it("drops a stub of wall", () => {
    // Bug: a three point wall left standing on a spit of dry ground.
    const ground: Ground = {
      ...testGround(),
      waterGap: (x, y) => (x > 0 && Math.abs(y + 95) < 0.1 * x ? 100 : 0),
    };
    expect(wallsOn(ground).flatMap((c) => c.runs)).toEqual([]);
  });

  it("stops at the edge of the sheet", () => {
    // Bug: walls drawn off the map.
    const ground: Ground = { ...testGround(), bounds: { x0: -100, y0: -200, x1: 100, y1: 0 } };
    const points = wallsOn(ground).flatMap((c) => c.runs.flat());
    expect(points.filter(([x, y]) => Math.abs(x) > 108 || y < -208 || y > 8)).toEqual([]);
  });
});

/** A square of side 2 * half round the origin, a vertex every 50 m, closed. */
function square(half: number): Point[] {
  const steps = Array.from({ length: (2 * half) / 50 }, (_, i) => -half + 50 * i);
  return [
    ...steps.map((v): Point => [v, -half]),
    ...steps.map((v): Point => [half, v]),
    ...steps.map((v): Point => [0 - v, half]),
    ...steps.map((v): Point => [-half, 0 - v]),
    [-half, -half],
  ];
}

const corridors: Corridor[] = [
  { ring: 0, born: 0.4, runs: [square(100)] },
  { ring: 1, born: 0.8, runs: [square(200)] },
];

function road(id: string, kind: RawRoad["kind"], points: Point[]): RawRoad {
  return { id, way: id, kind, points, raw: points.map(() => 0), stem: null };
}

const gatePin = (id: string, x: number, y: number) => ({ id, kind: "gate", x, y });

describe("gateWalls", () => {
  it("opens one gate per ring where an arterial crosses, and none for a street", () => {
    // Bug: streets piercing the wall, or the gate left off a ring.
    const walls = gateWalls({
      corridors,
      roads: [road("a", "arterial", [[0, 20], [300, 20]]), road("s", "street", [[0, 0], [0, 300]])],
      pins: [],
    });
    expect(walls.map((w) => w.gates.map((g) => [g.at, g.road, g.pin]))).toEqual([
      [[[100, 20], "a", null]],
      [[[200, 20], "a", null]],
    ]);
    expect(walls.map((w) => w.born)).toEqual([0.4, 0.8]);
    expect(Math.abs(walls[0].gates[0].angle)).toBeCloseTo(Math.PI / 2, 9);
  });

  it("makes one gate of a road through a corner of the wall", () => {
    // Bug: both segments that meet at the vertex counting their own gate.
    const [inner] = gateWalls({ corridors, roads: [road("a", "arterial", [[0, 0], [150, 0]])], pins: [] });
    expect(inner.gates).toHaveLength(1);
  });

  it("leaves no tower within 16 m of a gate, and no tower twice", () => {
    // Bug: a tower standing in the gateway, or a closed run's first vertex towered twice.
    const [inner] = gateWalls({ corridors, roads: [road("a", "arterial", [[0, 15], [150, 15]])], pins: [] });
    expect(inner.towers).not.toContainEqual([100, 0]);
    expect(inner.towers).toContainEqual([100, 50]);
    // 16 vertices round the square, one of them taken by the gate.
    expect(inner.towers).toHaveLength(15);
  });

  it("puts a pinned gate in the outermost wall only, and only within 120 m", () => {
    // Bug: the pin opening every ring, or reaching across the whole map.
    const [inner, outer] = gateWalls({
      corridors,
      roads: [road("a", "arterial", [[0, 20], [300, 20]])],
      pins: [gatePin("near", 30, 150), gatePin("far", 600, 600)],
    });
    expect(inner.gates.map((g) => g.pin)).toEqual([null]);
    expect(outer.gates.map((g) => [g.pin, g.at, g.road])).toEqual([
      [null, [200, 20], "a"],
      ["near", [30, 200], "a"],
    ]);
  });

  it("gives the road's own gate to a pin beside it", () => {
    // Bug: two gates side by side, or the crossing moved off its road.
    const outer = gateWalls({
      corridors,
      roads: [road("a", "arterial", [[0, 20], [300, 20]])],
      pins: [gatePin("g", 210, 28)],
    })[1];
    expect(outer.gates.map((g) => [g.at, g.pin])).toEqual([[[200, 20], "g"]]);
  });
});
