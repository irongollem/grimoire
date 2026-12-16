import { describe, expect, it } from "vitest";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing, segmentHit } from "@/mapwright/lib/town/geom";
import { arterials } from "@/mapwright/lib/town/arterials";
import { tune } from "@/mapwright/lib/town/params";
import { makeFrame } from "@/mapwright/lib/town/site";
import type { Context, RawRoad, Reserve } from "@/mapwright/lib/town/stageTypes";
import { testGround } from "@/mapwright/lib/town/testGround";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const RIVER = { y: 40, halfWidth: 15 };

function context(
  over: Partial<TownRecipe> = {},
  options: { river?: typeof RIVER | null; reserves?: Reserve[]; seed?: number } = {},
): Context {
  const { river = RIVER, reserves = [], seed = 7 } = options;
  const recipe: TownRecipe = {
    seed,
    strokes: [],
    pins: [],
    population: 1000,
    order: null,
    sprawl: 0.5,
    fortification: 0.5,
    greenery: 0.5,
    locks: [],
    ...over,
  };
  const ground = testGround({ river });
  const tuning = tune(recipe);
  const frame = makeFrame({ recipe, ground, tuning });
  const claims = {
    landmarks: [],
    plaza: { x: frame.centre[0], y: frame.centre[1], angle: 0, halfWidth: 27, halfDepth: 19 },
    reserves,
    square: { id: "square", stages: [] },
    notes: [],
  };
  return { recipe, tuning, ground, frame, claims, walls: [], locks: { roads: [], rings: [], lots: [], buildings: [] } };
}

function segments(road: RawRoad): [Point, Point][] {
  return road.points.slice(1).map((p, i): [Point, Point] => [road.points[i], p]);
}

const has = (road: RawRoad, p: Point) => road.points.some((q) => q[0] === p[0] && q[1] === p[1]);

describe("arterials", () => {
  it("crosses the river on the bridge and nowhere else, fording until born 0.30", () => {
    for (const seed of [1, 7, 23]) {
      const { roads, bridges } = arterials(context({}, { seed }));
      const over = roads.filter((r) => segments(r).some(([a, b]) => a[1] < RIVER.y !== b[1] < RIVER.y));
      expect(over.map((r) => r.kind)).toEqual(["bridge"]);
      expect(bridges).toHaveLength(1);
      expect(bridges[0].road).toBe(over[0].id);
      expect(bridges[0].stages).toEqual([
        { kind: "ford", born: 0 },
        { kind: "bridge", born: 0.3 },
      ]);
      // 15 m of half width and 16 m of landing each side.
      expect(Math.abs(bridges[0].a[1] - bridges[0].b[1])).toBeCloseTo(62);
      expect(roads.every((r) => r.raw.every((v) => v === 0))).toBe(true);
    }
  });

  it("bends a road round a small reserve without taking it another way", () => {
    // Bug: one pin beside a great road redraws it out to the edge of the sheet.
    const before = arterials(context({}, { river: null })).roads;
    const road = before[0];
    const [x, y] = road.points[Math.floor(road.points.length / 2)];
    const after = arterials(context({}, { river: null, reserves: [{ x: x + 4, y: y + 4, r: 30 }] })).roads;
    const same = after.find((r) => r.id === road.id)!;
    const far = road.points.filter(([px, py]) => Math.hypot(px - x, py - y) > 120);
    expect(far.length).toBeGreaterThan(20);
    expect(far.filter((p) => !has(same, p))).toEqual([]);
  });

  it("keeps every road out of a landmark's reserve", () => {
    // A ruled town thins its roads hardest, which is when a corner gets cut.
    for (const seed of [3, 4, 6]) {
      const open = context({ order: 1 }, { river: null, seed });
      const [cx, cy] = open.frame.centre;
      // A ring of reserves across the ways in, leaving gaps between them.
      const reserves: Reserve[] = [
        { x: cx + 110, y: cy, r: 50 },
        { x: cx - 110, y: cy, r: 50 },
        { x: cx, y: cy + 110, r: 50 },
        { x: cx, y: cy - 110, r: 50 },
      ];
      const { roads } = arterials(context({ order: 1 }, { river: null, reserves, seed }));
      expect(roads.length).toBeGreaterThan(1);
      for (const road of roads) {
        for (const [a, b] of segments(road)) {
          for (let k = 0; k <= 8; k++) {
            const x = a[0] + ((b[0] - a[0]) * k) / 8;
            const y = a[1] + ((b[1] - a[1]) * k) / 8;
            for (const r of reserves) expect(Math.hypot(x - r.x, y - r.y)).toBeGreaterThanOrEqual(r.r - 0.5);
          }
        }
      }
    }
  });

  it("joins roads on a shared vertex and never crosses or overlaps them", () => {
    // Seeds 38 and 41 route two spokes across each other far out, where they are not allowed to join.
    for (const seed of [1, 38, 41]) {
      for (const river of [RIVER, null]) {
        const { roads } = arterials(context({ order: 0 }, { river, seed }));
        for (let i = 0; i < roads.length; i++) {
          for (let j = i + 1; j < roads.length; j++) {
            const [a, b] = [roads[i], roads[j]];
            expect(a.points.filter((p) => has(b, p)).length).toBeLessThanOrEqual(1);
            for (const [p, q] of segments(a)) {
              for (const [u, v] of segments(b)) {
                const t = segmentHit(p, q, u, v);
                if (t === null) continue;
                const hit: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
                const atVertex = (w: Point) => Math.hypot(w[0] - hit[0], w[1] - hit[1]) < 0.01;
                expect([p, q].some(atVertex) && [u, v].some(atVertex)).toBe(true);
              }
            }
          }
        }
      }
    }
  });

  it("does not move with the sprawl, greenery or fortification sliders", () => {
    for (const seed of [1, 7, 23]) {
      const base = arterials(context({}, { seed }));
      expect(arterials(context({ sprawl: 1, greenery: 0, fortification: 1 }, { seed }))).toEqual(base);
      expect(arterials(context({ sprawl: 0, greenery: 1, fortification: 0 }, { seed }))).toEqual(base);
    }
  });

  it("walks the stem round a landmark that stands before the bridge", () => {
    const plain = context({ pins: [{ id: "m", kind: "market", x: 0, y: -300 }] });
    const reserve: Reserve = { x: 0, y: -150, r: 40 };
    const { roads } = arterials(context(plain.recipe, { reserves: [reserve] }));
    const stem = roads[0];
    expect(stem.points[0]).toEqual([0, -300]);
    expect(stem.points[stem.points.length - 1]).toEqual(roads[1].points[0]);
    for (const [a, b] of segments(stem)) {
      expect(nearestOnSegment(a, b, reserve.x, reserve.y).distance).toBeGreaterThan(reserve.r - 2);
    }
  });

  it("goes round a locked ring", () => {
    const ctx = context({}, { river: null });
    const [cx, cy] = ctx.frame.centre;
    const [x0, y0, x1, y1] = [cx + 100, cy - 400, cx + 200, cy + 400];
    const ring: Point[] = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ];
    ctx.locks.rings.push(ring);
    for (const road of arterials(ctx).roads) {
      for (const [x, y] of road.points) expect(pointInRing(ring, x, y)).toBe(false);
    }
  });

  it("takes the land's roads in place of its own, under their names", () => {
    const site = { roads: [{ bearing: 0, name: "Salt" }, { bearing: Math.PI / 2 }] };
    const { roads } = arterials(context({ site }, { river: null }));
    expect(roads.map((r) => r.stem)).toEqual(["Salt", null]);
  });

  it("runs a road through a gate pin, in from it and out from it", () => {
    const pin = { id: "g", kind: "gate" as const, x: 300, y: -200 };
    const { roads } = arterials(context({ pins: [pin] }, { river: null }));
    const through = roads.filter((r) => has(r, [300, -200]));
    expect(through).toHaveLength(2);
    expect(through[0].way).toBe(through[1].way);
  });
});
