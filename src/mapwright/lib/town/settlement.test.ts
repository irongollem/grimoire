import { describe, expect, it } from "vitest";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { tune } from "@/mapwright/lib/town/params";
import { makeSettlement, NEVER_RAW } from "@/mapwright/lib/town/settlement";
import type { Frame, Ground, RawRoad, Reserve } from "@/mapwright/lib/town/stageTypes";
import { testGround } from "@/mapwright/lib/town/testGround";
import { latticeSite } from "@/mapwright/lib/town/wards";
import type { TownRecipe } from "@/mapwright/public/town";

const recipe: TownRecipe = {
  seed: 7,
  strokes: [],
  pins: [],
  population: 5000,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
};

/** A round town: sBase is kilometres from the centre, and the grain adds 0.03. */
const sBase = (x: number, y: number) => Math.sqrt(x * x + y * y) / 1000;
const frame: Frame = {
  centre: [0, 0],
  crossing: null,
  tan: [1, 0],
  nrm: [0, -1],
  side: 1,
  sBase,
  sAt: (x, y) => sBase(x, y) + 0.03,
};

/** One great road running east from the centre. */
const east: RawRoad = {
  id: "art-east",
  way: "art-east",
  kind: "arterial",
  points: Array.from({ length: 121 }, (_, i): [number, number] => [i * 20, 0]),
  raw: Array.from({ length: 121 }, () => 0),
  stem: null,
};

function settle(
  over: { ground?: Partial<Ground>; recipe?: Partial<TownRecipe>; reserves?: Reserve[]; roads?: RawRoad[] } = {},
) {
  const all = { ...recipe, ...over.recipe };
  return makeSettlement({
    recipe: all,
    tuning: tune(all),
    ground: { ...testGround(), ...over.ground },
    frame,
    claims: {
      landmarks: [],
      plaza: { x: 0, y: 0, angle: 0, halfWidth: 20, halfDepth: 20 },
      reserves: over.reserves ?? [],
      square: { id: "sq", stages: [] },
      notes: [],
    },
    arterials: over.roads ?? [east],
  });
}

describe("raw arrival", () => {
  it("leaves the middle of the town exactly as the frame has it", () => {
    // Bug: the new field leaking into the core, which would move every old house.
    const s = settle();
    for (const [x, y] of [[0, 0], [333, 7], [-511, 489], [0, -799]] as const) {
      expect(s.raw(x, y)).toBe(frame.sAt(x, y));
    }
  });

  it("settles along a great road before the open country", () => {
    // Bug: growth staying one disc, with no ribbons.
    const s = settle();
    // A stretch of road where no centre is earlier than the ribbon, and ground as far out away from it.
    const x = Array.from({ length: 30 }, (_, i) => 900 + i * 20).find((at) =>
      s.nuclei.every((n) => {
        const d = Math.sqrt((n.x - at) ** 2 + n.y * n.y);
        return d > n.radius + 40 || n.raw + (d - 40) / 600 > at / 1000 - 0.12;
      }),
    );
    expect(x).toBeDefined();
    if (x === undefined) return;
    // The foot is at x/1000, so the ribbon is that less 0.12; the open country that far out is past the mass.
    expect(x).toBeGreaterThan(1110);
    expect(s.raw(x, 0)).toBeCloseTo(x / 1000 - 0.12, 2);
    expect(s.raw(-x, 0)).toBe(NEVER_RAW);
  });

  it("settles a centre along the road before the road round it", () => {
    // Bug: the nuclei listed for the wards but never drawing the town to them.
    const s = settle();
    expect(s.nuclei.length).toBeGreaterThan(0);
    // Off the road by 60 m, where the ribbon is later than the centre itself.
    const far = s.nuclei.filter((n) => n.raw + 60 / 600 < sBase(n.x, n.y) - 0.12 + 60 / 450 && n.x < 1500);
    expect(far.length).toBeGreaterThan(0);
    for (const n of far) expect(s.raw(n.x, 60)).toBeLessThan(sBase(n.x, 60) - 0.12 + 60 / 450);
  });

  it("never reaches the open country past the last of the mass, the far roads or the sheet's margin", () => {
    // Bug: a town that in time covers the whole sheet.
    const s = settle();
    // Mass: 1.3 km out it would arrive at 1.38, past 1.3.
    expect(s.raw(-1300, 0)).toBe(NEVER_RAW);
    // Ribbon: past sBase 1.55 the road is bare.
    expect(s.raw(1650, 0)).toBe(NEVER_RAW);
    // Beside the road: a ribbon of 1.58 is past the last limit too.
    expect(s.raw(1300, 180)).toBe(NEVER_RAW);
    // Margin: a sheet that ends 100 m past the point.
    const tight = settle({ ground: { bounds: { x0: -1500, y0: -1500, x1: 1400, y1: 1500 } } });
    expect(s.raw(1300, 0)).toBeLessThan(1.3);
    expect(tight.raw(1300, 0)).toBe(NEVER_RAW);
  });

  it("builds late on a slope in hills, and not at all differently on lowland", () => {
    // Bug: hills that grow like a plain.
    const ground = { height: (x: number) => x * 0.16 };
    const flat = settle();
    const hills = settle({ ground, recipe: { land: { form: "hills" } } });
    expect(hills.raw(-1000, 0) - flat.raw(-1000, 0)).toBeCloseTo(0.075, 3);
    expect(settle({ ground }).raw(-1000, 0)).toBe(flat.raw(-1000, 0));
  });
});

describe("canBuild", () => {
  it("refuses water, cleared ground, brushed forest and reserves", () => {
    // Bug: houses counted, walls run round or places laid on ground nobody can build on.
    const at = (ground: Partial<Ground>, reserves: Reserve[] = []) => settle({ ground, reserves }).canBuild(400, 400);
    expect(at({})).toBe(true);
    expect(at({ waterGap: () => 0 })).toBe(false);
    expect(at({ clear: () => 1 })).toBe(false);
    expect(at({ brushedForest: () => true })).toBe(false);
    expect(at({}, [{ x: 400, y: 400, r: 40 }])).toBe(false);
  });

  it("refuses a steep slope in hills and mountains only", () => {
    // Bug: a town up a cliff, or the default ground changing because it has slopes.
    const ground = { height: (x: number) => x * 0.3 };
    for (const form of ["hills", "mountains"] as const) {
      expect(settle({ ground, recipe: { land: { form } } }).canBuild(400, 400)).toBe(false);
    }
    expect(settle({ ground, recipe: { land: { form: "lowland" } } }).canBuild(400, 400)).toBe(true);
    expect(settle({ ground }).canBuild(400, 400)).toBe(true);
  });
});

describe("quarters", () => {
  it("are the ward lattice's, one set of traits to a quarter", () => {
    // Bug: traits changing under a block, or quarters that cut across the wards.
    const s = settle();
    for (const [i, j] of [[0, 0], [3, -2], [-4, 1]] as const) {
      const [x, y] = latticeSite(recipe.seed, i, j);
      expect(s.quarter(x + 25, y - 25)).toBe(s.quarter(x, y));
    }
    const [ax, ay] = latticeSite(recipe.seed, 0, 0);
    const [bx, by] = latticeSite(recipe.seed, 1, 0);
    expect(s.quarter(ax, ay)).not.toEqual(s.quarter(bx, by));
  });

  it("are tight inside and roomy outside", () => {
    // Bug: the bias lost or turned round.
    const s = settle();
    const plot = (from: number, to: number) => {
      const found: number[] = [];
      for (let i = -6; i <= 6; i++) {
        for (let j = -6; j <= 6; j++) {
          const [x, y] = latticeSite(recipe.seed, i, j);
          if (sBase(x, y) >= from && sBase(x, y) < to) found.push(s.quarter(x, y).plot);
        }
      }
      return found.reduce((a, b) => a + b, 0) / found.length;
    };
    expect(plot(0, 0.45)).toBeLessThan(1);
    expect(plot(1.1, 2)).toBeGreaterThan(1.1);
  });
});

describe("dwellingsBy", () => {
  it("rises with raw time and counts only ground that can be built on", () => {
    // Bug: an estimate that falls as the town grows, or counts the lake.
    const whole = settle({ roads: [] });
    let last = 0;
    for (let t = 0; t <= 1.6; t += 0.05) {
      const now = whole.dwellingsBy(t);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
    const half = settle({ roads: [], ground: { waterGap: (_x, y) => (y > 0 ? 0 : 100) } });
    expect(whole.dwellingsBy(0)).toBe(0);
    expect(half.dwellingsBy(1.2) / whole.dwellingsBy(1.2)).toBeCloseTo(0.5, 1);
  });

  it("is fed by the great roads only", () => {
    // Bug: the bridge or a street making ribbons over water.
    const s = settle({ roads: [{ ...east, kind: "bridge" }] });
    expect(s.nuclei).toEqual([]);
    expect(nearestOnPolyline(east.points, 1100, 0).distance).toBe(0);
    expect(s.raw(1100, 0)).toBeCloseTo(1.15, 2);
  });
});
