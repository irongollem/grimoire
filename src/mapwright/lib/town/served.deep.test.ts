/*
 * What is drawn at a moment (#1456): a street only once it serves something, a name only on a street, quarter or
 * green with houses. The maintainer's complaint was a town ringed by a web of empty, named lanes.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { testGround } from "@/mapwright/lib/town/testGround";
import { markFronted } from "@/mapwright/lib/town/served";
import { townAt } from "@/mapwright/lib/town/view";
import { NEVER } from "@/mapwright/public/town";
import type { Grid, Label, Road, TownModel, TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

// ---- A town drawn by hand ----

const STEP = 10;
const HALF = 500;

/** The reach grid as the generator fills it: the earliest house within 30 m of each point. */
function reach(houses: [x: number, y: number, born: number][]): Grid {
  const cols = (2 * HALF) / STEP + 1;
  const values: number[] = [];
  for (let r = 0; r < cols; r++) {
    for (let c = 0; c < cols; c++) {
      const [x, y] = [c * STEP - HALF, r * STEP - HALF];
      const near = houses.filter(([hx, hy]) => (hx - x) ** 2 + (hy - y) ** 2 <= 900);
      values.push(Math.min(NEVER, ...near.map((h) => h[2])));
    }
  }
  return { x0: -HALF, y0: -HALF, step: STEP, cols, rows: cols, values };
}

/** A road from `a` to `b` with a vertex every 20 m, there from `since`. */
function road(id: string, kind: Road["kind"], a: Point, b: Point, since = 0.1): Road {
  const count = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 20);
  const points = Array.from({ length: count + 1 }, (_, i): Point => [a[0] + ((b[0] - a[0]) * i) / count, a[1] + ((b[1] - a[1]) * i) / count]);
  const dates = points.map(() => since);
  const never = points.map(() => NEVER);
  return { id, way: id, kind, points, since: [dates, never, never, never] };
}

/** The roads with the date of the first house on each stretch: a house fronts the nearest road within 14 m. */
function fronted(roads: readonly Road[], houses: [x: number, y: number, born: number][]): Road[] {
  const dates = new Map(roads.map((r) => [r, r.points.slice(1).map(() => NEVER)]));
  for (const [x, y, born] of houses) {
    let best: { road: Road; segment: number; distance: number } | null = null;
    for (const r of roads) {
      const hit = nearestOnPolyline(r.points, x, y);
      if (hit.distance <= 14 && (!best || hit.distance < best.distance)) best = { road: r, ...hit };
    }
    if (best) dates.get(best.road)![best.segment] = Math.min(dates.get(best.road)![best.segment], born);
  }
  return roads.map((r) => ({ ...r, fronted: dates.get(r) }));
}

const label = (id: string, kind: Label["kind"], ref: string, at: Point | null = null): Label => ({
  id,
  kind,
  ref,
  at,
  along: null,
  span: null,
  priority: 1,
  texts: [{ born: 0, text: id }],
});

function town(over: Partial<TownModel>, houses: [number, number, number][] = []): TownModel {
  const flat = reach(houses);
  return {
    crags: [],
    hilly: false,
    metresPerUnit: 1,
    bounds: { x0: -HALF, y0: -HALF, x1: HALF, y1: HALF },
    centre: [0, 0],
    crossing: null,
    dwellingBorn: [],
    capacity: 0,
    bridges: [],
    blocks: [],
    lots: [],
    buildings: [],
    landmarks: [],
    squares: [],
    walls: [],
    wards: [],
    water: [],
    outskirts: { fields: [], hedges: [], trees: [], relief: [] },
    ground: { reach: flat, height: flat, cover: flat },
    labels: [],
    notes: [],
    ...over,
    // A list of their own, and copies of the roads: the dates are kept by it, and two towns here may share them.
    roads: fronted(over.roads ?? [], houses),
  };
}

/** The great road along y = 0, a lane south from it, and a lane on east from the end of that one. */
const high = road("high", "arterial", [-200, 0], [200, 0]);
const south = road("south", "street", [0, 0], [0, 200]);
const east = road("east", "street", [0, 200], [200, 200]);
const lanes = [high, south, east];
const names = [label("high", "street", "high"), label("south", "street", "south"), label("east", "street", "east")];

const drawn = (model: TownModel, t: number) =>
  Object.fromEntries(townAt(model, t).roads.map((r) => [r.id, r.points.length]));

describe("what a street is drawn for", () => {
  it("draws the great road alone while nobody lives anywhere", () => {
    // Bug: the whole street plan drawn from the start, lanes with no house (the empty web).
    expect(drawn(town({ roads: lanes }), 0.9)).toEqual({ high: 21 });
  });

  it("draws the lane that joins a locked block to the town from the block's first house, with no house fronting it", () => {
    // Bug: the lane laid back from a locked block (locks.ts, id "lane...") counted as an empty street and left
    // undrawn, so the block stood alone in the fields with the way to it missing. Nothing but the id marks it.
    const lane = road("lane300_200", "spur", [0, 0], [0, 200], 0.3);
    const model = town({ roads: [high, lane] });
    markFronted(model);
    expect(model.roads.find((r) => r.id === lane.id)?.pinned).toBe(true);
    expect(drawn(model, 0.9)).toEqual({ high: 21, [lane.id]: 11 });
    // The same road under any other name serves no house and is not drawn.
    const stray = town({ roads: [high, road("south", "spur", [0, 0], [0, 200], 0.3)] });
    markFronted(stray);
    expect(drawn(stray, 0.9)).toEqual({ high: 21 });
  });

  it("draws a lane with its first house, and the way back to the great road with it, no farther", () => {
    // Bug: the house's own stretch alone, a lane floating in the fields; or the whole lane to its far end.
    const model = town({ roads: lanes }, [[100, 210, 0.5]]);
    expect(drawn(model, 0.4)).toEqual({ high: 21 });
    const after = townAt(model, 0.5);
    expect(after.roads.map((r) => r.id)).toEqual(["high", "south", "east"]);
    expect(after.roads[1].points).toEqual(south.points);
    const reached = after.roads[2].points;
    expect(reached[0]).toEqual([0, 200]);
    expect(reached[reached.length - 1][0]).toBeGreaterThanOrEqual(100);
    expect(reached[reached.length - 1][0]).toBeLessThan(150);
  });

  it("brings the way back whichever end of the lane was laid first", () => {
    // Bug: a lane laid towards the great road walked back from its far end, so it floats in the fields.
    const inward = road("south", "street", [0, 200], [0, 0]);
    const model = town({ roads: [high, inward] }, [[10, 190, 0.5]]);
    expect(drawn(model, 0.5)).toEqual({ high: 21, south: 11 });
  });

  it("waits for a street to exist, whatever house stands there", () => {
    // Bug: a house beside a street not yet built puts it on the map early.
    const late = road("south", "street", [0, 0], [0, 200], 0.8);
    const model = town({ roads: [high, late] }, [[10, 200, 0.2]]);
    expect(drawn(model, 0.5)).toEqual({ high: 21 });
    expect(drawn(model, 0.8)).toEqual({ high: 21, south: 11 });
  });

  it("leads to a landmark and to a gate as it does to a house", () => {
    // Bug: a mill or a gate left in the grass with no way to it.
    const mill = { id: "m", kind: "mill" as const, at: [-20, 190] as Point, angle: 0, radius: 10, pin: null, stages: [{ born: 0.3, form: "mill", parts: [] }] };
    const gate = { at: [200, 200] as Point, angle: 0, road: "east", pin: null };
    const wall = { id: "w", born: 0.6, ring: 0, kind: "stone" as const, runs: [], gates: [gate], towers: [] };
    const model = town({ roads: lanes, landmarks: [mill], walls: [wall] });
    expect(drawn(model, 0.2)).toEqual({ high: 21 });
    expect(drawn(model, 0.3).south).toBe(11);
    expect(drawn(model, 0.3).east).toBeUndefined();
    expect(drawn(model, 0.6).east).toBe(11);
  });

  it("takes a moment culled of its lots and houses the same way", () => {
    // Bug: houses read from the lots, which the renderer culls to the sheet, so a pan takes streets away.
    const lot = { id: "l", born: 0.5, ring: [], frontage: [[100, 200], [110, 200]] as [Point, Point], road: "east", block: null, ward: null, garden: null };
    const model = town({ roads: lanes, lots: [lot] }, [[100, 210, 0.5]]);
    const culled = { ...model, lots: [], buildings: [] };
    expect(drawn(culled, 0.5)).toEqual(drawn(model, 0.5));
    expect(Object.keys(drawn(culled, 0.5))).toEqual(["high", "south", "east"]);
  });
});

describe("what is named", () => {
  const texts = (model: TownModel, t: number) => townAt(model, t).labels.map((l) => l.id);

  it("names a street only once it has houses, not for being the way to them", () => {
    // Bug: names on the great roads out in the fields and on the empty lane leading to a house.
    const model = town({ roads: lanes, labels: names }, [[100, 210, 0.5]]);
    expect(texts(model, 0.4)).toEqual([]);
    const after = town({ roads: lanes, labels: names }, [[100, 210, 0.5], [-100, 10, 0.7]]);
    expect(texts(after, 0.5)).toEqual(["east"]);
    expect(texts(after, 0.7)).toEqual(["high", "east"]);
  });

  it("names a quarter once more than one house stands round its name", () => {
    // Bug: THE WORKYARDS written across empty fields, or across one farm.
    const labels = [label("yards", "district", "w", [0, 300])];
    const houses: [number, number, number][] = [
      [-40, 300, 0.2],
      [40, 300, 0.4],
    ];
    const model = town({ labels }, houses.slice(0, 1));
    expect(texts(model, 0.9)).toEqual([]);
    const two = town({ labels }, houses);
    expect(texts(two, 0.3)).toEqual([]);
    expect(texts(two, 0.4)).toEqual(["yards"]);
  });

  it("opens a green in the fields, and its name, only when a house looks onto it", () => {
    // Bug: a bare white polygon out in the country. The first square is the town's own and is always there.
    const square = (id: string, x: number) => ({
      id,
      stages: [{ born: 0, kind: "green" as const, ring: [[x - 20, 280], [x + 20, 280], [x + 20, 320], [x - 20, 320]] as Point[] }],
    });
    const model = town({ squares: [square("own", -300), square("out", 300)], labels: [label("out", "square", "out", [300, 300])] }, [
      [340, 300, 0.5],
    ]);
    expect(townAt(model, 0.4).squares.map((s) => s.id)).toEqual(["own"]);
    expect(texts(model, 0.4)).toEqual([]);
    expect(townAt(model, 0.5).squares.map((s) => s.id)).toEqual(["own", "out"]);
    expect(texts(model, 0.5)).toEqual(["out"]);
  });

  it("washes no block that has no house yet", () => {
    // Bug: Monk shades whole empty blocks as built ground.
    const block = { id: "b", born: 0, gone: NEVER, parent: null, ward: null, locked: false, ring: [[100, 100], [200, 100], [200, 200], [100, 200]] as Point[] };
    const model = town({ blocks: [block] }, [[150, 120, 0.5]]);
    expect(townAt(model, 0.4).blocks).toEqual([]);
    expect(townAt(model, 0.5).blocks.map((b) => b.id)).toEqual(["b"]);
  });
});

// ---- Real towns ----

/** The flat test ground, with its grids as fine as real ground's, which the reach grid takes its step from. */
function flatGround() {
  const ground = testGround({ river: { y: 60, halfWidth: 12 } });
  const cols = 313;
  return { ...ground, heightGrid: { x0: -2496, y0: -2496, step: 16, cols, rows: cols, values: Array<number>(cols * cols).fill(5) } };
}

const recipe = (over: Partial<TownRecipe>): TownRecipe => ({
  seed: 7,
  strokes: [],
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
  ...over,
});
const site = { rivers: [{ enter: [-1500, 40] as Point, leave: [1500, 90] as Point, width: 24 }] };

const SEEDS: { name: string; make: () => TownModel }[] = [
  { name: "seed 7, flat ground", make: () => townOnGround(recipe({ seed: 7 }), flatGround()) },
  { name: "seed 11, flat ground, tight sprawl", make: () => townOnGround(recipe({ seed: 11, sprawl: 0.2 }), flatGround()) },
  { name: "seed 21, real ground", make: () => generateTown(recipe({ seed: 21, site })) },
  { name: "seed 31, real ground, wide sprawl", make: () => generateTown(recipe({ seed: 31, sprawl: 0.8, site })) },
];

/*
 * The most of the drawn streets, great roads apart, that may have no building corner within 25 m. A lane belongs
 * where houses front it, or as the way to one, and a house is read as fronting the stretch its frontage is
 * nearest (`road.fronted`). The canvas town (mapwright.js, the same seeds and sizes, measured the same way) has
 * 2.2% to 4.7% empty at 800 souls, 2.0% to 7.5% at 2,800, 2.7% to 7.6% at 7,200 and 2.7% to 5.9% at 20,000. A
 * hamlet-sized town is allowed what the canvas has: its few houses stand far apart and each brings its whole way
 * back. These sit just above the worst of the four seeds here (3.4%, 10.8%, 0.7% and 0.2%; 2,800 is the seed
 * with the tight sprawl, whose long spurs lead to landmarks). Before the rule it was 39% to 76%, and with houses
 * read within 42 m of a street, as it was until the fronts, 14% to 25% at 2,800.
 */
const LIMITS: [souls: number, share: number][] = [
  [800, 0.05],
  [2800, 0.115],
  [7200, 0.015],
  [20000, 0.005],
];

const through = (r: Road) => r.kind === "arterial" || r.kind === "bridge";

const BESIDE = 25;

/** Whether any building standing at `t` has a corner within `within` of the point. */
function buildingsAt(model: TownModel, t: number) {
  const cells = new Map<string, Point[]>();
  for (const building of model.buildings) {
    if (building.born > t) continue;
    for (const [x, y] of building.parts[0].ring) {
      const key = `${Math.floor(x / BESIDE)},${Math.floor(y / BESIDE)}`;
      cells.set(key, [...(cells.get(key) ?? []), [x, y]]);
    }
  }
  return (x: number, y: number) => {
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const corners = cells.get(`${Math.floor(x / BESIDE) + i},${Math.floor(y / BESIDE) + j}`) ?? [];
        if (corners.some(([a, b]) => Math.hypot(a - x, b - y) <= BESIDE)) return true;
      }
    }
    return false;
  };
}

/** The points every 5 m along a road. */
function along(points: readonly Point[]): Point[] {
  return points.slice(1).flatMap(([x, y], i) => {
    const [px, py] = points[i];
    const count = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / 5));
    return Array.from({ length: count }, (_, k): Point => [px + ((x - px) * (k + 0.5)) / count, py + ((y - py) * (k + 0.5)) / count]);
  });
}

/** Ids of the drawn roads that no run of shared points joins to a great road. */
function adrift(roads: readonly Road[]): string[] {
  const at = new Map<string, Road[]>();
  for (const r of roads) for (const p of r.points) at.set(`${p}`, [...(at.get(`${p}`) ?? []), r]);
  const seen = new Set(roads.filter(through));
  const queue = [...seen];
  for (let next = queue.pop(); next; next = queue.pop()) {
    for (const p of next.points) {
      for (const other of at.get(`${p}`) ?? []) {
        if (!seen.has(other)) {
          seen.add(other);
          queue.push(other);
        }
      }
    }
  }
  return roads.filter((r) => !seen.has(r)).map((r) => r.id);
}

describe.each(SEEDS)("drawn streets have a reason: $name", ({ make }) => {
  let model: TownModel;
  beforeAll(() => {
    model = make();
  }, 60_000);

  it("dates each stretch of street by the first house that fronts it, and no stretch without one", () => {
    // Bug: a house read as fronting its neighbours' stretches too (lanes drawn that nobody lives on), or a lot's
    // own stretch left undated (its street held back while it stands).
    const byId = new Map(model.roads.map((r) => [r.id, r]));
    const first = new Map<string, number>();
    for (const lot of model.lots) {
      const road = byId.get(lot.road) as Road;
      const [a, b] = lot.frontage;
      const { segment } = nearestOnPolyline(road.points, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      const key = `${road.id} ${segment}`;
      first.set(key, Math.min(first.get(key) ?? NEVER, lot.born));
    }
    const dates = model.roads.flatMap((r) => (r.fronted ?? []).map((date, i) => [`${r.id} ${i}`, date] as const));
    expect(dates.length).toBeGreaterThan(100);
    expect(dates.filter(([key, date]) => date !== (first.get(key) ?? NEVER)).map(([key]) => key)).toEqual([]);
  });

  it.each(LIMITS)("at %i souls, little of the streets stands empty, all of it leads back, every name has houses", (souls, limit) => {
    const t = bornForPopulation(souls);
    const shown = townAt(model, t);
    const built = buildingsAt(model, t);
    const streets = shown.roads.filter((r) => !through(r)).flatMap((r) => along(r.points));
    expect(streets.length).toBeGreaterThan(200);
    expect(streets.filter(([x, y]) => !built(x, y)).length / streets.length).toBeLessThan(limit);

    expect(adrift(shown.roads)).toEqual([]);

    const unhoused = shown.labels
      .filter((l) => l.kind === "street")
      .filter((l) => !shown.roads.filter((r) => r.way === l.ref).some((r) => along(r.points).some(([x, y]) => built(x, y))))
      .map((l) => l.id);
    expect(unhoused).toEqual([]);
    expect(shown.labels.some((l) => l.kind === "street")).toBe(true);

    const near = (at: Point, within: number) =>
      shown.buildings.filter((b) => b.parts[0].ring.some(([x, y]) => Math.hypot(x - at[0], y - at[1]) <= within)).length;
    expect(shown.labels.filter((l) => l.kind === "district" && l.at && near(l.at, 120) < 2).map((l) => l.id)).toEqual([]);
    expect(shown.squares.slice(1).filter((s) => near(s.stages[0].ring[0], 90) === 0).map((s) => s.id)).toEqual([]);
  }, 60_000);
});

describe("the way to a placed pin", () => {
  const PINS: [seed: number, x: number, y: number][] = [
    [7, -450, -300],
    [1, 400, 300],
    [2, 300, -500],
    [11, -600, 200],
  ];

  it.each(PINS)("seed %i: the spur to a place pin %i,%i is drawn at every size, joined at its inner end", (seed, x, y) => {
    // Bug: the spur to a pin is generated but dated by when houses would reach it, and fronted by none, so it was
    // drawn 0 segments of 30 (decision 7: roads route to pins) and the pin stood in the fields with no way to it.
    const model = townOnGround(
      recipe({ seed, pins: [{ id: "p", kind: "place", x, y }] }),
      flatGround(),
    );
    const spur = model.roads.find((r) => r.kind === "spur" && r.points.some(([px, py]) => px === x && py === y));
    expect(spur, "the generator made no spur for the pin: the case proves nothing").toBeDefined();
    const whole = spur as Road;
    for (const souls of [90, 600, 2800, 20000]) {
      const shown = townAt(model, bornForPopulation(souls)).roads;
      const pieces = shown.filter((r) => r.id === whole.id || r.id.startsWith(`${whole.id}:`));
      expect(pieces.reduce((n, r) => n + r.points.length - 1, 0), `${souls} souls`).toBe(whole.points.length - 1);
      const inner = whole.points[0];
      const joined = shown.some((r) => !pieces.includes(r) && r.points.some(([px, py]) => Math.hypot(px - inner[0], py - inner[1]) < 1));
      expect(joined, `${souls} souls: the spur's inner end meets a street drawn`).toBe(true);
    }
  });

  it("marks only the spur that ends at a place pin, and leaves a town with no pin as it was", () => {
    // Bug: every spur (a lane to a landmark, to a house) exempted from the fronted rule, so empty lanes return.
    const bare = townOnGround(recipe({ seed: 7 }), flatGround());
    expect(bare.roads.filter((r) => r.pinned)).toEqual([]);
    const pinned = townOnGround(recipe({ seed: 7, pins: [{ id: "p", kind: "place", x: -450, y: -300 }] }), flatGround());
    expect(pinned.roads.filter((r) => r.pinned).map((r) => r.id)).toEqual(["spur-900_-600"]);
  }, 60_000);
});
