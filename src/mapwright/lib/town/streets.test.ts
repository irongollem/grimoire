import { describe, expect, it } from "vitest";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { arterials } from "@/mapwright/lib/town/arterials";
import { segmentHit } from "@/mapwright/lib/town/geom";
import { landmarkStage } from "@/mapwright/lib/town/landmarkPlans";
import { tune } from "@/mapwright/lib/town/params";
import { makeFrame } from "@/mapwright/lib/town/site";
import type { Context, Corridor, RawLandmark, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { growStreets } from "@/mapwright/lib/town/streets";
import { testGround } from "@/mapwright/lib/town/testGround";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const RIVER = { y: 40, halfWidth: 15 };

function context(over: Partial<TownRecipe> = {}, seed = 7, walled = true): Context {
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
  const ground = testGround({ river: RIVER });
  const tuning = tune(recipe);
  const frame = makeFrame({ recipe, ground, tuning });
  const [cx, cy] = frame.centre;
  const at: Point = [cx + 150, cy - 90];
  const temple: RawLandmark = {
    id: "temple",
    kind: "temple",
    at,
    angle: 0,
    radius: 30,
    pin: null,
    stages: [landmarkStage("temple", "shrine", at, 0, 0.07)],
  };
  // A square wall 180 m out, on the centre's bank.
  const wall: Corridor = {
    ring: 0,
    born: 0.5,
    runs: [
      [
        [cx - 180, cy - 10],
        [cx - 180, cy - 180],
        [cx + 180, cy - 180],
        [cx + 180, cy - 10],
      ],
    ],
  };
  const claims = {
    landmarks: [temple],
    plaza: { x: cx, y: cy, angle: 0, halfWidth: 27, halfDepth: 19 },
    reserves: [{ x: at[0], y: at[1], r: 30 }],
    square: { id: "square", stages: [] },
    notes: [],
  };
  return {
    recipe,
    tuning,
    ground,
    frame,
    claims,
    walls: walled ? [wall] : [],
    locks: { roads: [], rings: [], lots: [], buildings: [] },
  };
}

function grown(ctx: Context) {
  return growStreets({ ctx, arterials: arterials(ctx).roads });
}

function segments(road: RawRoad): [Point, Point][] {
  return road.points.slice(1).map((p, i): [Point, Point] => [road.points[i], p]);
}

const SEEDS = [1, 7, 23];
const towns = SEEDS.map((seed) => ({ ctx: context({}, seed), roads: grown(context({}, seed)).roads }));
const streetsOf = (roads: RawRoad[]) => roads.filter((r) => r.kind === "street");

describe("growStreets", () => {
  it("grows a town's worth of streets and a spur to the temple", () => {
    for (const { roads } of towns) {
      expect(streetsOf(roads).length).toBeGreaterThan(50);
      const spur = roads.find((r) => r.kind === "spur");
      expect(spur?.raw.every((v) => v === 0.07)).toBe(true);
    }
  });

  it("keeps every street dry, out of the reserve and off the wall", () => {
    for (const { ctx, roads } of towns) {
      const reserve = ctx.claims.reserves[0];
      for (const road of streetsOf(roads)) {
        for (const [a, b] of segments(road)) {
          for (let k = 0; k <= 8; k++) {
            const x = a[0] + ((b[0] - a[0]) * k) / 8;
            const y = a[1] + ((b[1] - a[1]) * k) / 8;
            expect(ctx.ground.waterGap(x, y)).toBeGreaterThanOrEqual(2);
            expect(Math.hypot(x - reserve.x, y - reserve.y)).toBeGreaterThan(reserve.r);
          }
          for (const run of ctx.walls[0].runs) {
            for (let i = 1; i < run.length; i++) expect(segmentHit(a, b, run[i - 1], run[i])).toBeNull();
          }
        }
      }
    }
  });

  it("starts no street across the market place", () => {
    const ctx = context();
    const plaza = { ...ctx.claims.plaza, halfWidth: 110, halfDepth: 80 };
    ctx.claims.plaza = plaza;
    const streets = streetsOf(grown(ctx).roads);
    expect(streets.length).toBeGreaterThan(0);
    for (const road of streets) {
      for (const [x, y] of road.points.slice(1)) {
        expect(Math.abs(x - plaza.x) < plaza.halfWidth && Math.abs(y - plaza.y) < plaza.halfDepth).toBe(false);
      }
    }
  });

  it("does not join a street to a road where that road crosses the market place", () => {
    for (const { ctx, roads } of towns) {
      const { plaza } = ctx.claims;
      for (const road of streetsOf(roads)) {
        for (const [a, b] of segments(road)) {
          for (let k = 0; k <= 8; k++) {
            const x = a[0] + ((b[0] - a[0]) * k) / 8;
            const y = a[1] + ((b[1] - a[1]) * k) / 8;
            expect(Math.abs(x - plaza.x) < plaza.halfWidth && Math.abs(y - plaza.y) < plaza.halfDepth).toBe(false);
          }
        }
      }
    }
  });

  it("never lets raw time fall along a road", () => {
    for (const { roads } of towns) {
      for (const road of roads) {
        expect(road.raw).toHaveLength(road.points.length);
        for (let i = 1; i < road.raw.length; i++) expect(road.raw[i]).toBeGreaterThanOrEqual(road.raw[i - 1]);
      }
    }
  });

  it("makes every junction a vertex of both roads", () => {
    for (const { roads } of towns) {
      const lines = roads.filter((r) => r.kind !== "bridge");
      for (const road of lines.filter((r) => r.kind !== "arterial")) {
        for (const end of [road.points[0], road.points[road.points.length - 1]]) {
          for (const other of lines) {
            if (other === road) continue;
            const touches = segments(other).some(([a, b]) => nearestOnSegment(a, b, end[0], end[1]).distance < 1e-6);
            if (touches) expect(other.points).toContainEqual(end);
          }
        }
      }
      // And nothing crosses anywhere else.
      for (let i = 0; i < lines.length; i++) {
        for (let j = i + 1; j < lines.length; j++) {
          for (const [p, q] of segments(lines[i])) {
            for (const [u, v] of segments(lines[j])) {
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
  });

  it("does not depend on the order the arterials come in, and leaves them untouched", () => {
    const ctx = context();
    const input = arterials(ctx).roads;
    const snapshot = structuredClone(input);
    const forward = growStreets({ ctx, arterials: input });
    expect(input).toEqual(snapshot);
    expect(growStreets({ ctx, arterials: [...input].reverse() })).toEqual(forward);
  });

  it("does not move with greenery or fortification while the walls stay", () => {
    const ctx = context({ greenery: 0, fortification: 1 });
    expect(grown(ctx).roads).toEqual(towns[1].roads);
  });

  it("keeps locked roads first, with a date for every vertex it adds", () => {
    const ctx = context({}, 7, false);
    const [cx, cy] = ctx.frame.centre;
    const points: Point[] = [
      [cx - 200, cy - 60],
      [cx + 100, cy - 60],
    ];
    const lock: RawRoad = {
      id: "lock",
      way: "lock",
      kind: "street",
      points,
      raw: [0, 0],
      stem: null,
      since: [
        [0, 0],
        [0.2, 0.4],
        [2, 2],
        [2, 2],
      ],
    };
    ctx.locks.roads.push(lock);
    const road = grown(ctx).roads[0];
    expect(road.id).toBe("lock");
    expect(road.points.length).toBeGreaterThan(2);
    for (const dates of road.since ?? []) expect(dates).toHaveLength(road.points.length);
    expect(road.since?.[1][1]).toBe(0.4);
    expect(lock.points).toHaveLength(2);
  });

  it("grows nothing where the DM brushed it clear or brushed a forest", () => {
    const clear = context();
    clear.ground.clear = () => 1;
    expect(streetsOf(grown(clear).roads)).toEqual([]);
    const forest = context();
    forest.ground.brushedForest = () => true;
    expect(streetsOf(grown(forest).roads)).toEqual([]);
  });

  it("grows nothing new inside a locked ring", () => {
    const ctx = context();
    const [cx, cy] = ctx.frame.centre;
    const ring: Point[] = [
      [cx - 2000, cy - 2000],
      [cx + 2000, cy - 2000],
      [cx + 2000, cy + 2000],
      [cx - 2000, cy + 2000],
    ];
    ctx.locks.rings.push(ring);
    expect(streetsOf(growStreets({ ctx, arterials: arterials(context()).roads }).roads)).toEqual([]);
  });

  it("does not let a branch cross the far side of its own parent", () => {
    // Two arms 24 m apart on one road: a street off one arm reaches the other in its second step.
    for (const seed of [1, 7, 23, 41]) {
      const ctx = context({ order: 1 }, seed, false);
      const [cx, cy] = ctx.frame.centre;
      // Away from the river.
      const away = ctx.frame.nrm[1];
      const points: Point[] = [];
      for (let x = -300; x <= -100; x += 20) points.push([cx + x, cy + away * 60]);
      for (let x = -100; x >= -300; x -= 20) points.push([cx + x, cy + away * 84]);
      const hairpin: RawRoad = {
        id: "hairpin",
        way: "hairpin",
        kind: "street",
        points,
        raw: points.map(() => 0),
        stem: null,
      };
      ctx.locks.roads.push(hairpin);
      const roads = growStreets({ ctx, arterials: [] }).roads;
      const parent = roads[0];
      for (const road of roads.slice(1)) {
        for (const [p, q] of segments(road)) {
          for (const [u, v] of segments(parent)) {
            const t = segmentHit(p, q, u, v);
            if (t === null) continue;
            const hit: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
            expect(parent.points.some((w) => Math.hypot(w[0] - hit[0], w[1] - hit[1]) < 0.01)).toBe(true);
          }
        }
      }
    }
  });

  it("runs a spur to a placed pin, and says so when one cannot be reached", () => {
    const pins: TownRecipe["pins"] = [
      { id: "shack", kind: "place", x: 260, y: -250 },
      { id: "island", kind: "place", x: 0, y: RIVER.y },
    ];
    const { roads, notes } = grown(context({ pins }));
    expect(roads.some((r) => r.kind === "spur" && r.points.some(([x, y]) => x === 260 && y === -250))).toBe(true);
    expect(notes).toEqual([{ kind: "pin-unreachable", ref: "island" }]);
  });
});
