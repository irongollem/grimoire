import { describe, expect, it } from "vitest";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { makeOutskirts } from "@/mapwright/lib/town/outskirts";
import type { Claims, Frame, Ground, RawLot, RawRoad, ToBorn } from "@/mapwright/lib/town/stageTypes";
import { testGround } from "@/mapwright/lib/town/testGround";
import { NEVER } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const HALF = 500;
const RIVER = { y: 100, halfWidth: 8 };
/** Small enough to sit wholly inside a field. */
const WELL = { x: -200, y: -200, r: 3 };

function ground(options: Parameters<typeof testGround>[0] = {}, extra: Partial<Ground> = {}): Ground {
  return { ...testGround(options), bounds: { x0: -HALF, y0: -HALF, x1: HALF, y1: HALF }, ...extra };
}

function frame(sBase = 1, sAt = 0.8): Frame {
  return {
    centre: [0, 0],
    crossing: null,
    tan: [1, 0],
    nrm: [0, -1],
    side: 1,
    sBase: () => sBase,
    sAt: () => sAt,
  };
}

function claims(reserves: Claims["reserves"] = []): Claims {
  return {
    landmarks: [],
    plaza: { x: 0, y: 0, angle: 0, halfWidth: 27, halfDepth: 19 },
    reserves,
    square: { id: "square", stages: [] },
    notes: [],
  };
}

const toBorn: ToBorn = (raw) => (raw > 1 ? NEVER : raw);

function make(over: Partial<Parameters<typeof makeOutskirts>[0]> = {}, greenery = 0.5) {
  return makeOutskirts({
    seed: 1456,
    tuning: { order: null, spread: 1, gapScale: 1, wallBorn: [null, null], greenery },
    ground: ground(),
    frame: frame(),
    claims: claims(),
    roads: [],
    buildings: [],
    lots: [],
    toBorn,
    ...over,
  });
}

function trees(flat: number[]) {
  const out: { x: number; y: number; radius: number; born: number; gone: number }[] = [];
  for (let i = 0; i < flat.length; i += 5) {
    const [x, y, radius, born, gone] = flat.slice(i, i + 5);
    out.push({ x, y, radius, born, gone });
  }
  return out;
}

const road: RawRoad = {
  id: "r",
  way: "w",
  kind: "street",
  points: [
    [-HALF, 250],
    [HALF, 260],
  ],
  raw: [0, 0],
  stem: null,
};

describe("makeOutskirts", () => {
  it("lays no field over water, a reserve or cleared ground", () => {
    const cleared = (x: number, y: number) => (Math.abs(x - 200) < 100 && Math.abs(y + 200) < 100 ? 1 : 0);
    const { fields } = make({ ground: ground({ river: RIVER }, { clear: cleared }), claims: claims([WELL]) });
    expect(fields.length).toBeGreaterThan(40);
    for (const { ring, strips } of fields) {
      expect(pointInRing(ring, WELL.x, WELL.y)).toBe(false);
      for (const [x, y] of [...ring, ...strips.flat()]) {
        expect(Math.abs(y - RIVER.y) - RIVER.halfWidth).toBeGreaterThan(0);
        expect(Math.hypot(x - WELL.x, y - WELL.y)).toBeGreaterThan(WELL.r);
        expect(cleared(x, y)).toBe(0);
      }
    }
  });

  it("keeps fields out of the woods", () => {
    const wooded = ground({}, { cover: (x) => (x > 0 ? 1 : 0) });
    const { fields } = make({ ground: wooded, frame: frame(1.5, 0.8) });
    expect(fields.length).toBeGreaterThan(20);
    expect(fields.flatMap((f) => f.ring).every(([x]) => x <= 0)).toBe(true);
  });

  it("ploughs a field in strips and hedges some of the strip lines", () => {
    const { fields, hedges } = make();
    expect(hedges.length).toBeGreaterThan(0);
    const lines = new Set(fields.flatMap((f) => f.strips));
    expect(hedges.every((h) => lines.has(h.points))).toBe(true);
    expect(hedges.length).toBeLessThan(lines.size / 2);
  });

  it("changes the trees with greenery, and no field", () => {
    const bare = make({}, 0);
    const lush = make({}, 1);
    expect(lush.fields).toEqual(bare.fields);
    // Lone trees go by 0.5 + greenery, so three times as many are wanted.
    expect(trees(lush.trees).length).toBeGreaterThan(2 * trees(bare.trees).length);
  });

  it("ends a field when the town reaches it, and drops one reached before it was cleared", () => {
    // Born 0.36 * 1 - 0.32 = 0.04; gone is 0.1 of raw time ahead of the town's edge.
    const { fields, hedges } = make({ frame: frame(1, 0.8) });
    for (const item of [...fields, ...hedges]) {
      expect(item.born).toBeCloseTo(0.04, 9);
      expect(item.gone).toBeCloseTo(0.7, 9);
    }
    expect(make({ frame: frame(1, 0.12) }).fields).toEqual([]);
  });

  it("keeps the fields past the last streets for good", () => {
    // Bug: the ranked clock reaches far farms, so a city would lose every field round it.
    const { fields } = make({ frame: frame(2, 2), toBorn: (raw) => raw / 4 });
    expect(fields.length).toBeGreaterThan(20);
    expect(fields.every((f) => f.gone === NEVER)).toBe(true);
  });

  it("clears a lone tree when the town arrives and leaves the woods standing", () => {
    for (const tree of trees(make().trees)) {
      expect(tree.born).toBe(0);
      expect(tree.gone).toBeCloseTo(0.95, 9);
    }
    const wooded = make({ ground: ground({}, { cover: () => 1 }), frame: frame(1.5, 0.8) });
    const woods = trees(wooded.trees);
    // A 1000 m square holds about 15,600 lattice nodes of 8 m, and four in five are planted.
    expect(woods.length).toBeGreaterThan(11000);
    expect(woods.filter((t) => t.gone === NEVER).length).toBeGreaterThan(11000);
  });

  it("drops a lone tree the town had reached by the founding", () => {
    expect(make({ toBorn: () => 0 }).trees).toEqual([]);
  });

  it("plants no tree on a road, a reserve, the plaza or cleared ground", () => {
    const reserve = { x: 200, y: -200, r: 60 };
    const wooded = ground({}, { cover: () => 1, clear: (x) => (x < -400 ? 1 : 0) });
    const found = trees(make({ ground: wooded, frame: frame(1.5, 0.8), claims: claims([reserve]), roads: [road] }).trees);
    for (const { x, y } of found) {
      expect(nearestOnSegment(road.points[0], road.points[1], x, y).distance).toBeGreaterThan(6.9);
      expect(Math.hypot(x - reserve.x, y - reserve.y)).toBeGreaterThan(65.9);
      expect(Math.abs(x) < 32.9 && Math.abs(y) < 24.9).toBe(false);
      expect(x).toBeGreaterThan(-400.1);
    }
  });

  it("orders the trees from north to south", () => {
    const found = trees(make().trees);
    expect(found).toEqual([...found].sort((a, b) => a.y - b.y || a.x - b.x));
  });

  it("plants some crofts with trees that come with the house", () => {
    const lots: RawLot[] = Array.from({ length: 40 }, (_, i) => {
      const x = -400 + 20 * i;
      const ring: Point[] = [
        [x, -300],
        [x + 10, -300],
        [x + 10, -280],
        [x, -280],
      ];
      return {
        id: `lot${i}`,
        ring,
        frontage: [ring[0], ring[1]],
        road: "r",
        block: null,
        ward: null,
        born: 0.2,
        garden: { ring, born: 0.3 },
      };
    });
    const none = ground({}, { waterGap: () => 0 });
    const found = trees(make({ ground: none, lots }).trees);
    // Water stops the lone trees, so these are the crofts': about 42 in 100, three trees to a 20 m garden.
    expect(found.length % 3).toBe(0);
    expect(found.length / 3).toBeGreaterThan(8);
    expect(found.length / 3).toBeLessThan(26);
    for (const tree of found) {
      expect([tree.born, tree.gone]).toEqual([0.2, NEVER]);
      expect(lots.some((lot) => pointInRing(lot.ring, tree.x, tree.y))).toBe(true);
    }
  });

  it("hachures a slope downhill and leaves flat or gentle ground bare", () => {
    expect(make().relief).toEqual([]);
    expect(make({ ground: ground({ heightAt: (x) => 0.02 * x }) }).relief).toEqual([]);
    const { relief } = make({ ground: ground({ heightAt: (x) => 0.1 * x }) });
    // One to a 15 m cell over 1000 m.
    expect(relief.length / 4).toBeGreaterThan(4000);
    for (let i = 0; i < relief.length; i += 4) {
      // Uphill is east, so the foot is 13 m west, the longest a stroke gets.
      expect(relief[i + 2]).toBeCloseTo(relief[i] - 13, 6);
      expect(relief[i + 3]).toBe(relief[i + 1]);
    }
    expect(make({ ground: ground({ heightAt: (x) => 0.1 * x }, { waterGap: () => 0 }) }).relief).toEqual([]);
  });

  it("writes only numbers that survive JSON", () => {
    const hill = ground({ heightAt: (x, y) => 0.1 * x - 0.05 * y, river: RIVER }, { cover: (x) => (x > 200 ? 1 : 0) });
    const out = make({ ground: hill, frame: frame(1.5, 0.8), roads: [road] });
    const numbers = [
      ...out.trees,
      ...out.relief,
      ...out.fields.flatMap((f) => [f.born, f.gone, f.shade, ...f.ring.flat(), ...f.strips.flat(2)]),
    ];
    expect(numbers.every((n) => Number.isFinite(n) && !Object.is(n, -0))).toBe(true);
  });
});
