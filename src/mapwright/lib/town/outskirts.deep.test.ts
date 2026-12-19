import { describe, expect, it, vi } from "vitest";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { townOnGround } from "@/mapwright/lib/town/generate";
import { makeOutskirts } from "@/mapwright/lib/town/outskirts";
import { NEVER_RAW } from "@/mapwright/lib/town/settlement";
import type { Claims, Frame, Ground, RawLot, RawRoad, ToBorn } from "@/mapwright/lib/town/stageTypes";
import { testGround } from "@/mapwright/lib/town/testGround";
import { NEVER, TREE_KINDS, type Building, type TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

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
/** Ground the town never comes to. */
const beyond = { raw: () => NEVER_RAW };

function make(over: Partial<Parameters<typeof makeOutskirts>[0]> = {}, greenery = 0.5) {
  return makeOutskirts({
    seed: 1456,
    tuning: { order: null, spread: 1, gapScale: 1, wallBorn: [null, null, null], greenery },
    ground: ground(),
    frame: frame(),
    // With no suburbs the town arrives where the frame says.
    settlement: { raw: over.frame?.sAt ?? frame().sAt },
    claims: claims(),
    roads: [],
    buildings: [],
    lots: [],
    kept: { buildings: [], lots: [] },
    toBorn,
    ...over,
  });
}

function trees(flat: number[]) {
  const out: { x: number; y: number; radius: number; born: number; gone: number; kind: string }[] = [];
  for (let i = 0; i < flat.length; i += 6) {
    const [x, y, radius, born, gone, kind] = flat.slice(i, i + 6);
    out.push({ x, y, radius, born, gone, kind: TREE_KINDS[kind] });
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

const recipe: TownRecipe = {
  seed: 7,
  strokes: [],
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
};
/** From hamlet to past the last dwelling. */
const MOMENTS = [0.02, 0.05, 0.1, 0.18, 0.3, 0.45, 0.6, 0.8, 1, 1.3];
const alive = (item: { born: number; gone?: number }, t: number) => item.born <= t && t < (item.gone ?? NEVER);

/** Hash cells of 100 m, so a test asks only what is near a thing: a city has thousands of houses and fields. */
const CELL = 100;
const cellsOf = (x0: number, y0: number, x1: number, y1: number) => {
  const keys: string[] = [];
  for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
    for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) keys.push(`${cx},${cy}`);
  }
  return keys;
};
function filed<T>(items: readonly T[], where: (item: T) => [number, number][]): Map<string, T[]> {
  const grid = new Map<string, T[]>();
  for (const item of items) {
    for (const [x, y] of where(item)) {
      const key = cellsOf(x, y, x, y)[0];
      const held = grid.get(key);
      if (!held) grid.set(key, [item]);
      else if (held[held.length - 1] !== item) held.push(item);
    }
  }
  return grid;
}
const nearby = <T,>(grid: Map<string, T[]>, ring: readonly [number, number][]): Set<T> => {
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const found = new Set<T>();
  for (const key of cellsOf(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))) {
    for (const item of grid.get(key) ?? []) found.add(item);
  }
  return found;
};

describe("the country round a generated town", { timeout: 60_000 }, () => {
  const town = townOnGround(recipe, testGround());
  const all = trees(town.outskirts.trees);
  const treeGrid = filed(all, (tree) => [[tree.x, tree.y]]);
  const houseGrid = filed(town.buildings, (b) => b.parts.flatMap((p) => p.ring));

  it("stands no tree in a standing house", () => {
    // Bug: lone and croft trees outlived the ground they stood on being built over.
    const stuck: string[] = [];
    for (const t of MOMENTS) {
      for (const building of town.buildings) {
        for (const part of building.parts.filter((p) => alive(building, t) && alive(p, t))) {
          for (const { x, y, ...tree } of nearby(treeGrid, part.ring)) {
            if (alive(tree, t) && pointInRing(part.ring, x, y)) stuck.push(`${t} ${building.id} ${x},${y}`);
          }
        }
      }
    }
    expect(stuck).toEqual([]);
  });

  it("stands no house in a field still tilled", () => {
    // Bug: a field was dated by its middle, so the streets built into its near edge first.
    const stuck: string[] = [];
    for (const t of MOMENTS) {
      for (const field of town.outskirts.fields.filter((f) => alive(f, t))) {
        for (const building of nearby(houseGrid, field.ring)) {
          if (!alive(building, t)) continue;
          const inside = building.parts.some((p) => p.ring.some(([x, y]) => pointInRing(field.ring, x, y)));
          if (inside) stuck.push(`${t} ${building.id}`);
        }
      }
    }
    expect(stuck).toEqual([]);
  });

  it("lays no field strip on a cliff's face, even where the face lies between the field's samples", () => {
    // Bug: a field asked only at its corners and middle, with a face narrower than the field running between them.
    const face = (_x: number, y: number) => y > 118 && y < 142;
    const fields = make({ ground: ground({}, { cliff: face }), frame: frame(1.5, 0.8) }).fields;
    expect(fields.length).toBeGreaterThan(0);
    expect(fields.flatMap((f) => f.strips.flat()).filter(([x, y]) => face(x, y))).toEqual([]);
    // Without the face the same ground has fields over that band, or the test shows nothing.
    const bare = make({ frame: frame(1.5, 0.8) }).fields;
    expect(bare.flatMap((f) => f.strips.flat()).filter(([x, y]) => face(x, y)).length).toBeGreaterThan(0);
  });

  it("fills a forest brushed inside the town with trees", () => {
    // Bug: woods were only planted past the streets, so a brushed forest in town got a handful of lone trees.
    const disc = { x: 90, y: 90, r: 84 };
    const flat = testGround();
    const forest = { ...flat, brushedForest: (x: number, y: number) => Math.hypot(x - disc.x, y - disc.y) <= disc.r };
    const woods = trees(townOnGround(recipe, forest).outskirts.trees).filter(
      (tree) => tree.kind === "wood" && alive(tree, 0) && Math.hypot(tree.x - disc.x, tree.y - disc.y) <= disc.r - 9,
    );
    // A 75 m disc holds about 276 nodes of 8 m; roads and reserves take some.
    expect(woods.length).toBeGreaterThan(180);
  });
});

describe("makeOutskirts", { timeout: 60_000 }, () => {
  it("ends the tilling of a field a locked house stands in, on its own date", () => {
    // Bug: a locked house standing inside a field that is ploughed on for ever.
    const bare = make({ frame: frame(1.5, 0.8) }).fields.filter((f) => f.gone > 0.2);
    const field = bare[Math.floor(bare.length / 2)];
    const [x, y] = field.ring[0].map((v, i) => (v + field.ring[2][i]) / 2);
    const ring: Point[] = [[x - 4, y - 4], [x + 4, y - 4], [x + 4, y + 4], [x - 4, y + 4]];
    const house = { id: "h", lot: "l", born: 0.2, parts: [{ born: 0.2, ring, ridge: [ring[0], ring[1]], role: "house" }] } as unknown as Building;
    const kept = make({ frame: frame(1.5, 0.8), kept: { buildings: [house], lots: [] } });
    const same = kept.fields.find((f) => pointInRing(f.ring, x, y));
    expect(same === undefined || same.gone <= 0.2).toBe(true);
  });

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
    const { fields } = make({ ground: wooded, frame: frame(1.5, 0.8), settlement: beyond });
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
    const { fields } = make({ frame: frame(2, 2), settlement: beyond, toBorn: (raw) => raw / 4 });
    expect(fields.length).toBeGreaterThan(20);
    expect(fields.every((f) => f.gone === NEVER)).toBe(true);
  });

  it("clears a lone tree when the town arrives and leaves the woods standing", () => {
    for (const tree of trees(make().trees)) {
      expect([tree.born, tree.kind]).toEqual([0, "lone"]);
      expect(tree.gone).toBeCloseTo(0.95, 9);
    }
    const wooded = make({ ground: ground({}, { cover: () => 1 }), frame: frame(1.5, 0.8), settlement: beyond });
    const woods = trees(wooded.trees);
    // A 1000 m square holds about 15,600 lattice nodes of 8 m, and four in five are planted.
    expect(woods.length).toBeGreaterThan(11000);
    expect(woods.filter((t) => t.gone === NEVER && t.kind === "wood").length).toBeGreaterThan(11000);
  });

  /** A small centre out in the country, which the town's own spread (sAt) never reaches. */
  const hamlet = { x: 200, y: 200, r: 150 };
  const inHamlet = (x: number, y: number) => Math.hypot(x - hamlet.x, y - hamlet.y) < hamlet.r;
  const settled = { raw: (x: number, y: number) => (inHamlet(x, y) ? 0.6 : NEVER_RAW) };

  it("gives up the fields of a small centre when it is settled, and tills the country round it", () => {
    // Bug: tilling ended by the town's distance alone, so strips stayed ploughed across a suburb.
    const { fields } = make({ frame: frame(1.3, NEVER_RAW), settlement: settled });
    const middle = (ring: Point[]): Point => [(ring[0][0] + ring[12][0]) / 2, (ring[0][1] + ring[12][1]) / 2];
    const goneNear = fields.filter((f) => {
      const [x, y] = middle(f.ring);
      return Math.hypot(x - hamlet.x, y - hamlet.y) < hamlet.r - 60;
    });
    expect(goneNear.length).toBeGreaterThan(0);
    for (const field of goneNear) expect(field.gone).toBeCloseTo(0.5, 9);
    expect(fields.filter((f) => f.gone === NEVER).length).toBeGreaterThan(20);
  });

  it("grows no wood on the ground of a small centre", () => {
    // Bug: woods kept off the town's own spread only, so a suburb stood in a forest.
    const wooded = ground({}, { cover: () => 1 });
    const found = trees(make({ ground: wooded, frame: frame(1.5, NEVER_RAW), settlement: settled }).trees);
    const woods = found.filter((t) => t.kind === "wood");
    expect(woods.length).toBeGreaterThan(5000);
    expect(woods.filter((t) => inHamlet(t.x, t.y))).toEqual([]);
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
      expect([tree.born, tree.gone, tree.kind]).toEqual([0.2, NEVER, "orchard"]);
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

  it("lays no field over a brushed forest smaller than the field", () => {
    // Bug: a brush inside one field's outline was drawn under standing crops.
    const { fields } = make();
    // A point out on a strip, well clear of the outline and the middle.
    const [x, y] = fields[0].strips[1][1];
    const forest = ground({}, { brushedForest: (px, py) => Math.hypot(px - x, py - y) < 1 });
    const inside = (found: { ring: Point[] }[]) => found.filter((f) => pointInRing(f.ring, x, y)).length;
    expect(inside(fields)).toBe(1);
    expect(inside(make({ ground: forest }).fields)).toBe(0);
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
