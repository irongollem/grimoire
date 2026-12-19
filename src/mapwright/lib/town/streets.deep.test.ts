import { describe, expect, it, vi } from "vitest";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { arterials } from "@/mapwright/lib/town/arterials";
import { segmentHit } from "@/mapwright/lib/town/geom";
import { landmarkStage } from "@/mapwright/lib/town/landmarkPlans";
import { tune } from "@/mapwright/lib/town/params";
import { metresOnFace } from "@/mapwright/lib/town/routes";
import { makeSettlement, NEVER_RAW } from "@/mapwright/lib/town/settlement";
import { makeFrame } from "@/mapwright/lib/town/site";
import type { Context, Corridor, RawLandmark, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { growStreets } from "@/mapwright/lib/town/streets";
import { testGround } from "@/mapwright/lib/town/testGround";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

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
  const at: Point = [cx + 150, cy - 60];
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
  const land = { recipe, tuning, ground, frame, claims };
  const settlement = makeSettlement({ ...land, arterials: arterials(land).roads });
  return { ...land, settlement, walls: walled ? [wall] : [] };
}

/** The settlement reads the ground once, so a brushed ground needs a new one. */
function resettle(ctx: Context): Context {
  ctx.settlement = makeSettlement({ ...ctx, arterials: arterials(ctx).roads });
  return ctx;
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

describe("growStreets", { timeout: 60_000 }, () => {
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
      // A road's box, so that only roads near each other are compared segment by segment: at 50,000 souls there
      // are thousands of them.
      const boxes = lines.map((r) => ({
        x0: Math.min(...r.points.map((p) => p[0])) - 1,
        x1: Math.max(...r.points.map((p) => p[0])) + 1,
        y0: Math.min(...r.points.map((p) => p[1])) - 1,
        y1: Math.max(...r.points.map((p) => p[1])) + 1,
      }));
      const apart = (i: number, j: number) =>
        boxes[i].x1 < boxes[j].x0 || boxes[j].x1 < boxes[i].x0 || boxes[i].y1 < boxes[j].y0 || boxes[j].y1 < boxes[i].y0;
      lines.forEach((road, i) => {
        if (road.kind === "arterial") return;
        for (const end of [road.points[0], road.points[road.points.length - 1]]) {
          lines.forEach((other, j) => {
            if (j === i || apart(i, j)) return;
            const touches = segments(other).some(([a, b]) => nearestOnSegment(a, b, end[0], end[1]).distance < 1e-6);
            if (touches) expect(other.points).toContainEqual(end);
          });
        }
      });
      // And nothing crosses anywhere else.
      for (let i = 0; i < lines.length; i++) {
        for (let j = i + 1; j < lines.length; j++) {
          if (apart(i, j)) continue;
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

  it("grows nothing where the DM brushed it clear or brushed a forest", () => {
    const clear = context();
    clear.ground.clear = () => 1;
    expect(streetsOf(grown(resettle(clear)).roads)).toEqual([]);
    const forest = context();
    forest.ground.brushedForest = () => true;
    expect(streetsOf(grown(resettle(forest)).roads)).toEqual([]);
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
      const roads = growStreets({ ctx, arterials: [hairpin] }).roads;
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

  it("grows no side street onto a cliff's face and crosses it with a spur only square", () => {
    // Bug: a straight spur to a pin cutting a face at a slant, and side streets walking up the rock.
    const pins: TownRecipe["pins"] = [{ id: "shack", kind: "place", x: 260, y: -250 }];
    const ctx = context({ pins });
    // A face 30 m deep, running north to south, between the pin and the road the spur goes to: the way straight to
    // it crosses at 45 degrees, 42 m of face, where a square crossing is 30.
    // The great roads are laid before the face is there, so that what is tested is the streets and the spur.
    const great = arterials(ctx).roads;
    ctx.ground = { ...ctx.ground, cliff: (x) => x > 215 && x < 245 };
    ctx.settlement = makeSettlement({ ...ctx, arterials: great });
    const { roads } = growStreets({ ctx, arterials: great });
    const onFace = (p: Point) => ctx.ground.cliff(p[0], p[1]);
    for (const road of streetsOf(roads)) {
      // A street may start on the face where a great road crosses it, but never step along or into it.
      expect(road.points.slice(2).filter(onFace), road.id).toEqual([]);
    }
    const spur = roads.find((r) => r.kind === "spur" && r.points.some(([x, y]) => x === 260 && y === -250));
    expect(spur).toBeDefined();
    expect(metresOnFace((spur as RawRoad).points, ctx.ground)).toBeLessThanOrEqual(36);
  });

  it("starts a street on both sides of the same vertex", () => {
    // Bug: a step is shorter than SNAP, so the second street snapped onto its twin at once and died, and whole
    // sides of a road stayed empty.
    for (const seed of SEEDS) {
      const ctx = context({ order: 1 }, seed, false);
      const [cx, cy] = ctx.frame.centre;
      const away = ctx.frame.nrm[1];
      const points = Array.from({ length: 31 }, (_, i): Point => [cx - 300 + i * 20, cy + away * 150]);
      const line: RawRoad = { id: "line", way: "line", kind: "street", points, raw: points.map(() => 0), stem: null };
      const [parent, ...rest] = growStreets({ ctx, arterials: [line] }).roads;
      const sides = new Map<string, Set<number>>();
      for (const road of rest) {
        const [from, next] = road.points;
        if (!parent.points.some((p) => p[0] === from[0] && p[1] === from[1])) continue;
        const held = sides.get(`${from}`) ?? new Set<number>();
        sides.set(`${from}`, held.add(Math.sign(next[1] - from[1])));
      }
      const both = [...sides.values()].filter((v) => v.size === 2).length;
      expect(both).toBeGreaterThan(2);
    }
  });

  it("builds only as far as the settlement reaches, and times streets by it", () => {
    // Bug: streets read the old round disc and spread past the compact town.
    const ctx = context({}, 7, false);
    const [cx, cy] = ctx.frame.centre;
    const reach = (x: number, y: number) => (Math.hypot(x - cx, y - cy) < 150 ? 0.4 : NEVER_RAW);
    ctx.settlement = { ...ctx.settlement, raw: reach };
    const streets = streetsOf(grown(ctx).roads);
    expect(streets.length).toBeGreaterThan(5);
    for (const road of streets) {
      // A last vertex may be snapped up to SNAP past the reach.
      for (const [x, y] of road.points) expect(Math.hypot(x - cx, y - cy)).toBeLessThan(150 + 14);
      expect(road.raw[0]).toBeLessThanOrEqual(0.4);
      expect(road.raw[1]).toBe(0.4);
    }
  });

  it("keeps streets out of the open places", () => {
    let places = 0;
    for (const { ctx, roads } of towns) {
      places += ctx.settlement.openPlaces.length;
      for (const road of streetsOf(roads)) {
        for (const [x, y] of road.points.slice(1)) expect(ctx.settlement.open(x, y)).toBeNull();
      }
    }
    expect(places).toBeGreaterThan(0);
  });

  it("bends streets in a town with no order and rules them in an ordered one", () => {
    // Radians turned per 100 m, over whole steps: the last one bends to meet its junction.
    const turning = (order: number) => {
      let turned = 0;
      let run = 0;
      for (const seed of SEEDS) {
        for (const road of streetsOf(grown(context({ order }, seed, false)).roads)) {
          const steps = segments(road).map(([a, b]) => [b[0] - a[0], b[1] - a[1]]);
          for (let i = 1; i < steps.length; i++) {
            const [[ax, ay], [bx, by]] = [steps[i - 1], steps[i]];
            if (Math.abs(Math.hypot(ax, ay) - 13) > 1e-6 || Math.abs(Math.hypot(bx, by) - 13) > 1e-6) continue;
            turned += Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
            run += 13;
          }
        }
      }
      return (turned / run) * 100;
    };
    const ruled = turning(1);
    expect(ruled).toBeLessThan(0.05);
    expect(turning(0)).toBeGreaterThan(ruled * 3);
  });
});
