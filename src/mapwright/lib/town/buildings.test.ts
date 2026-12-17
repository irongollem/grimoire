import { describe, expect, it } from "vitest";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { buildHouses } from "@/mapwright/lib/town/buildings";
import { boxHitsSegment, boxesOverlap, pointInRing, ringCentroid, type Box } from "@/mapwright/lib/town/geom";
import { tune } from "@/mapwright/lib/town/params";
import { NEVER_RAW } from "@/mapwright/lib/town/settlement";
import { makeFrame } from "@/mapwright/lib/town/site";
import type { Claims, Context, Ground, Quarter, RawRoad, Settlement } from "@/mapwright/lib/town/stageTypes";
import { testGround } from "@/mapwright/lib/town/testGround";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const recipe: TownRecipe = {
  seed: 1456,
  strokes: [],
  pins: [{ id: "m", kind: "market", x: 0, y: 0 }],
  population: 1000,
  order: null,
  sprawl: 0.5,
  fortification: 0,
  greenery: 0.5,
  locks: [],
};

const noClaims: Claims = {
  landmarks: [],
  plaza: { x: 9000, y: 9000, angle: 0, halfWidth: 1, halfDepth: 1 },
  reserves: [],
  square: { id: "sq", stages: [] },
  notes: [],
};

const plain: Quarter = { grain: 1, plot: 1, gap: 1, open: 0, bend: 1 };

/** Open flat ground reached as the frame says, one plain quarter, unless told otherwise. */
function land(frame: Context["frame"], over: Partial<Settlement> = {}): Settlement {
  return {
    canBuild: () => true,
    raw: (x, y) => frame.sAt(x, y),
    quarter: () => plain,
    open: () => null,
    nuclei: [],
    openPlaces: [],
    dwellingsBy: () => 0,
    ...over,
  };
}

/** `s` fixes the raw time everywhere, which picks the zone; without it the real frame is used. */
function context(
  over: Partial<Context> & { s?: number; ground?: Ground; settled?: Partial<Settlement> } = {},
): Context {
  const { s, settled, ...rest } = over;
  const ground = rest.ground ?? testGround();
  const tuning = tune(recipe);
  const frame = makeFrame({ recipe, ground, tuning });
  return {
    recipe,
    tuning,
    ground,
    frame: s === undefined ? frame : { ...frame, sAt: () => s },
    settlement: land(s === undefined ? frame : { ...frame, sAt: () => s }, settled),
    claims: noClaims,
    walls: [],
    ...rest,
  };
}

function road(id: string, points: Point[], over: Partial<RawRoad> = {}): RawRoad {
  return { id, way: id, kind: "street", points, raw: points.map(() => 0), stem: null, ...over };
}

/** A long street with a second one crossing it and a third close behind, so footprints compete. */
const grid = [
  road("a", [[-300, 0], [300, 0]]),
  road("b", [[10, -150], [10, 150]]),
  road("c", [[-300, 30], [300, 30]]),
];

function boxOf(ring: Point[]): Box {
  const [a, b, c] = ring;
  const w = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
  const d = Math.sqrt((c[0] - b[0]) ** 2 + (c[1] - b[1]) ** 2);
  const [x, y] = ringCentroid(ring);
  return { x, y, cos: (b[0] - a[0]) / w, sin: (b[1] - a[1]) / w, halfW: w / 2, halfD: d / 2 };
}

function run(ctx: Context, roads: RawRoad[] = grid) {
  const out = buildHouses({ ctx, roads });
  const boxes = out.buildings.flatMap((b) => b.parts.map((p) => boxOf(p.ring)));
  const gardens = out.lots.flatMap((l) => (l.garden ? [boxOf(l.garden.ring)] : []));
  return { ...out, boxes, gardens };
}

const half = (box: Box) => Math.max(box.halfW, box.halfD);
const hitsRoad = (box: Box, roads: RawRoad[], margin: number) =>
  roads.some((r) => r.points.slice(1).some((q, i) => boxHitsSegment(box, r.points[i], q, margin)));

describe("buildHouses", () => {
  it("builds houses, wings and crofts to check the rules against", () => {
    // Bug: every candidate refused, which would let every test below pass on nothing.
    const { buildings, gardens } = run(context({ s: 0.5 }));
    expect(buildings.length).toBeGreaterThan(40);
    expect(buildings.some((b) => b.parts[1]?.role === "wing")).toBe(true);
    expect(gardens.length).toBeGreaterThan(20);
  });

  it("lets no two houses and no two crofts overlap, nor a croft another house", () => {
    // Bug: a house built into its neighbour round a corner, or a garden under somebody's roof.
    const { buildings, lots, boxes, gardens } = run(context({ s: 0.5 }));
    const clashes = (list: Box[]) => list.filter((a, i) => list.slice(i + 1).some((b) => boxesOverlap(a, b))).length;
    expect(clashes(boxes)).toBe(0);
    expect(clashes(gardens)).toBe(0);
    const trespass = lots.filter((lot) => {
      if (!lot.garden) return false;
      const croft = boxOf(lot.garden.ring);
      return buildings.some((b) => b.lot !== lot.id && b.parts.some((p) => boxesOverlap(croft, boxOf(p.ring))));
    });
    expect(trespass).toEqual([]);
  });

  it("keeps houses 2.7 m and crofts 2.2 m off every road, bridges too", () => {
    // Bug: a house standing on the cross street.
    const roads = [...grid, road("d", [[60, -100], [200, 100]], { kind: "bridge" })];
    const { boxes, gardens } = run(context({ s: 0.5 }), roads);
    expect(boxes.filter((b) => hitsRoad(b, roads, 2.69))).toEqual([]);
    expect(gardens.filter((b) => hitsRoad(b, roads, 2.19))).toEqual([]);
  });

  it("marches no frontage along a bridge", () => {
    // Bug: houses on the bridge deck.
    expect(run(context({ s: 0.5 }), [road("a", [[-300, 0], [300, 0]], { kind: "bridge" })]).buildings).toEqual([]);
  });

  it("stays 3.5 m from water, and crofts farther", () => {
    // Bug: a house or garden in the river.
    const ground = testGround({ river: { y: 22, halfWidth: 6 } });
    const { boxes, gardens, buildings } = run(context({ s: 0.5, ground }));
    expect(buildings.length).toBeGreaterThan(20);
    const gap = (box: Box) => {
      const ring = [-1, 1].flatMap((i) =>
        [-1, 1].map((j): Point => [
          box.x + box.cos * i * box.halfW - box.sin * j * box.halfD,
          box.y + box.sin * i * box.halfW + box.cos * j * box.halfD,
        ]),
      );
      return Math.min(...ring.map(([x, y]) => ground.waterGap(x, y)));
    };
    expect(boxes.filter((b) => gap(b) < 3.49)).toEqual([]);
    expect(gardens.filter((b) => ground.waterGap(b.x, b.y) < 2 * b.halfD * 0.7 + 2.99)).toEqual([]);
  });

  it("leaves the reserves and the turned plaza empty", () => {
    // Bug: houses inside the temple precinct or across the market.
    const claims: Claims = {
      ...noClaims,
      reserves: [{ x: -100, y: 0, r: 30 }],
      // A quarter turn: 40 m deep along the street, 15 m half-width across it.
      plaza: { x: 100, y: 0, angle: Math.PI / 2, halfWidth: 15, halfDepth: 40 },
    };
    const { boxes } = run(context({ s: 0.5, claims }));
    const inReserve = boxes.filter((b) => Math.sqrt((b.x + 100) ** 2 + b.y ** 2) < 30 + 0.7 * half(b) - 0.01);
    expect(inReserve).toEqual([]);
    const inPlaza = boxes.filter(
      (b) => Math.abs(b.x - 100) < 40 + 0.8 * half(b) - 0.01 && Math.abs(b.y) < 15 + 0.8 * half(b) - 0.01,
    );
    expect(inPlaza).toEqual([]);
    // Bug: the plaza read unturned, which clears 15 m along the street instead of 40.
    expect(boxes.some((b) => Math.abs(b.x - 100) > 50 && Math.abs(b.x - 100) < 90)).toBe(true);
  });

  it("keeps the wall corridor clear", () => {
    // Bug: houses where the wall is going to be built.
    const line: Point[] = [[-300, 18], [300, 18]];
    const { boxes } = run(context({ s: 0.5, walls: [{ ring: 0, born: 0.5, runs: [line] }] }));
    expect(boxes.length).toBeGreaterThan(20);
    expect(boxes.filter((b) => nearestOnPolyline(line, b.x, b.y).distance < 7.5 + 0.8 * half(b) - 0.01)).toEqual([]);
  });

  it("builds nothing where the DM brushed the ground clear", () => {
    // Bug: the clear brush ignored.
    const ground: Ground = { ...testGround(), clear: (x) => (x > 50 ? 1 : 0) };
    const { boxes } = run(context({ s: 0.5, ground }));
    expect(boxes.length).toBeGreaterThan(10);
    expect(boxes.filter((b) => b.x > 50)).toEqual([]);
  });

  it("builds nothing off the sheet", () => {
    // Bug: a house hanging over the edge of the map.
    const ground: Ground = { ...testGround(), bounds: { x0: -100, y0: -100, x1: 100, y1: 12 } };
    const { buildings } = run(context({ s: 0.5, ground }));
    expect(buildings.length).toBeGreaterThan(5);
    const off = buildings.flatMap((b) => b.parts.flatMap((p) => p.ring)).filter(([x, y]) => Math.abs(x) > 100 || y > 12);
    expect(off).toEqual([]);
  });

  it("changes nothing in the core when the sprawl changes the gaps", () => {
    // Bug: the gap scale applied to core plots, so the old town moves with the slider.
    const roads = [road("a", [[0, 0], [300, 0]])];
    const at = (gapScale: number, s: number) =>
      run(context({ s, tuning: { ...tune(recipe), gapScale } }), roads).buildings;
    expect(at(1.6, 0.1)).toEqual(at(0.6, 0.1));
    expect(at(1.6, 0.5)).not.toEqual(at(0.6, 0.5));
  });

  it.each([0.5, 0.9])("still builds a tight town at raw %s", (s) => {
    // Bug: a setback scaled under the road clearance, so the densest sprawl setting removes the houses.
    const roads = [road("a", [[0, 0], [300, 0]])];
    const count = (gapScale: number) =>
      run(context({ s, tuning: { ...tune(recipe), gapScale } }), roads).buildings.length;
    expect(count(0.6)).toBeGreaterThan(count(1));
  });

  it("leaves every other house alone when a road is added far away", () => {
    // Bug: draws from a running counter, so one new road reshuffles the whole town.
    const before = run(context());
    const after = run(context(), [road("0far", [[-300, 600], [300, 600]], { kind: "arterial" }), ...grid]);
    expect(after.buildings.length).toBeGreaterThan(before.buildings.length);
    expect(after.buildings.filter((b) => b.parts[0].ring[0][1] < 300)).toEqual(before.buildings);
    expect(after.lots.filter((l) => l.ring[0][1] < 300)).toEqual(before.lots);
  });

  it("does not depend on the order the roads arrive in", () => {
    // Bug: marching in input order, so the winner of a corner plot changes between runs.
    expect(run(context({ s: 0.5 }), [...grid].reverse())).toEqual(run(context({ s: 0.5 })));
  });

  it("puts each house in its lot, fronting its road, with the croft behind", () => {
    // Bug: frontage taken from the back corners, a lot that misses its house, or the wrong road id.
    const roads = [road("a", [[-300, 0], [300, 0]])];
    const { lots, buildings } = run(context({ s: 0.5 }), roads);
    buildings.forEach((building, i) => {
      const lot = lots[i];
      const [hx, hy] = ringCentroid(building.parts[0].ring);
      expect(building.lot).toBe(lot.id);
      expect(lot.road).toBe("a");
      expect(pointInRing(lot.ring, hx, hy)).toBe(true);
      expect(Math.abs(lot.frontage[0][1])).toBeLessThan(Math.abs(hy));
      if (!lot.garden) return;
      const [gx, gy] = ringCentroid(lot.garden.ring);
      expect(pointInRing(lot.ring, gx, gy)).toBe(true);
      expect(Math.abs(gy)).toBeGreaterThan(Math.abs(hy));
      expect(lot.garden.born).toBeCloseTo(lot.born + 0.015, 10);
    });
  });

  it("dates a house from its road or its ground, whichever is later", () => {
    // Bug: houses older than the street they front.
    const late = road("a", [[-300, 0], [300, 0]], { kind: "arterial", raw: [0.9, 0.9] });
    expect(run(context({ s: 0.5 }), [late]).buildings.every((b) => b.born >= 0.9 && b.born < 0.9 + 0.17)).toBe(true);
    const early = run(context({ s: 0.6 }), [road("a", [[-300, 0], [300, 0]], { kind: "arterial" })]).buildings;
    expect(early.every((b) => b.born >= 0.6 && b.born < 0.6 + 0.17)).toBe(true);
  });

  it("builds up the far suburbs over a short spell", () => {
    // Bug: the far suburbs trickling in, so their ribbons stay gappy.
    const far = run(context({ s: 0.9 }), [road("a", [[-300, 0], [300, 0]])]).buildings;
    expect(far.every((b) => b.born >= 0.9 && b.born < 0.94)).toBe(true);
  });

  it("builds up no side street before the village's great roads", () => {
    // Bug: side street houses ranked with the lane's, which leaves the lane half empty at 600 souls.
    const { buildings } = run(context({ s: 0.2 }), [road("a", [[-300, 0], [300, 0]])]);
    expect(buildings.length).toBeGreaterThan(20);
    expect(buildings.every((b) => b.born >= 0.74)).toBe(true);
  });

  it("dates a village's great road houses by the plain distance, the lane first", () => {
    // Bug: dated by the noisy ground, so the lane fills with holes; or every great road at once.
    const base = context({ s: 0.2 });
    const ctx = { ...base, frame: { ...base.frame, centre: [0, 0] as Point, sBase: () => 0.1 } };
    const roads = [
      road("a", [[0, 0], [300, 0]], { kind: "arterial" }),
      road("b", [[0, 200], [300, 200]], { kind: "arterial" }),
    ];
    const { buildings, lots } = run(ctx, roads);
    const born = (id: string) => buildings.filter((_, i) => lots[i].road === id).map((b) => b.born);
    expect(born("a").length).toBeGreaterThan(10);
    expect(born("a").every((b) => b >= 0.1 && b < 0.14)).toBe(true);
    expect(born("b").every((b) => b >= 0.14 && b < 0.18)).toBe(true);
  });

  it("lays the village's long tofts before a side street's houses, which keep off them", () => {
    // Bug: a house on the street behind taking the ground, so the lane's gardens are stubs or none.
    const roads = [
      road("a", [[-300, 0], [300, 0]], { kind: "arterial" }),
      road("b", [[-300, 48], [300, 48]]),
    ];
    const { buildings, lots } = run(context({ s: 0.2 }), roads);
    const tofts = lots.flatMap((l) => (l.road === "a" && l.garden ? [boxOf(l.garden.ring)] : []));
    const behind = tofts.filter((t) => t.y > 0);
    expect(behind.length).toBeGreaterThan(15);
    expect(behind.filter((t) => 2 * t.halfD >= 21.9).length / behind.length).toBeGreaterThan(0.8);
    const back = buildings.filter((_, i) => lots[i].road === "b").flatMap((b) => b.parts.map((p) => boxOf(p.ring)));
    expect(back.length).toBeGreaterThan(10);
    expect(back.filter((b) => tofts.some((t) => boxesOverlap(t, b)))).toEqual([]);
  });

  it("builds no house where the settlement never reaches, whatever the plain distance says", () => {
    // Bug: houses dated by the old noisy distance, so the suburbs spread as one disc again.
    const never: Partial<Settlement> = { raw: (_x, y) => (y > 1 ? NEVER_RAW : 0.5) };
    const { boxes } = run(context({ s: 0.5, settled: never }), [road("a", [[-300, 0], [300, 0]])]);
    expect(boxes.length).toBeGreaterThan(10);
    expect(boxes.filter((b) => b.y > 0)).toEqual([]);
  });

  it("takes a house's zone from where the settlement has got to, not the plain distance", () => {
    // Bug: a ribbon's houses zoned by distance, so an early centre out along a road is built as farmland.
    const early = run(context({ s: 0.9, settled: { raw: () => 0.1 } }), [road("a", [[-300, 0], [300, 0]])]).buildings;
    expect(early.length).toBeGreaterThan(10);
    expect(early.filter((b) => b.zone !== "core")).toEqual([]);
  });

  it("builds only farms where the town never reaches, a few together round a steading and none alone", () => {
    // Bug: farmhouses strung evenly along every road to the edge of the sheet, or houses out there.
    const ground: Ground = { ...testGround(), bounds: { x0: -3000, y0: -3000, x1: 3000, y1: 3000 } };
    const lines = [-2100, -1400, -700, 0, 700, 1400, 2100];
    const far = lines.map((y) => road(`a${y}`, [[-2900, y], [2900, y]], { raw: [1.1, 1.1] }));
    const farms = run(context({ s: NEVER_RAW, ground }), far).buildings;
    expect(farms.length).toBeGreaterThan(20);
    expect(farms.every((b) => b.use === "farm" && b.born >= 1.1 && b.born < 2 && b.parts.length === 1)).toBe(true);
    let groups = 0;
    for (const y of lines) {
      const at = farms
        .map((b) => ringCentroid(b.parts[0].ring))
        .filter(([, fy]) => Math.abs(fy - y) < 100)
        .map(([x]) => x)
        .sort((a, b) => a - b);
      let group: number[] = [];
      for (const [i, x] of at.entries()) {
        group.push(x);
        if (i + 1 < at.length && at[i + 1] - x < 100) continue;
        expect(group.length, `${y} ${x}`).toBeGreaterThan(1);
        expect(x - group[0], `${y} ${x}`).toBeLessThanOrEqual(120);
        groups++;
        group = [];
      }
    }
    // A point to a 260 m cell, a third of them used: far fewer than one group every 100 m of road.
    expect(groups).toBeLessThan((lines.length * 5800) / 500);
  });

  it("drops a farm that would stand alone", () => {
    // Bug: a lone farmhouse where only one of a steading's plots would go in.
    const ground: Ground = { ...testGround(), bounds: { x0: -3000, y0: -3000, x1: 3000, y1: 3000 } };
    let room = 1;
    const settled: Partial<Settlement> = { canBuild: () => room-- > 0 };
    const out = run(context({ s: NEVER_RAW, ground, settled }), [road("a", [[-2900, 0], [2900, 0]])]);
    expect(room).toBeLessThan(0);
    expect(out.buildings).toEqual([]);
  });

  it("leaves ground it may not build on, and the open places, without a house", () => {
    // Bug: houses on the steep hillside or across the churchyard.
    const roads = [road("a", [[-300, 0], [300, 0]])];
    // A green beside the road, which a house may not even clip with a corner.
    const ring: Point[] = [[-150, 4], [-110, 4], [-110, 40], [-150, 40]];
    const square = { id: "sq", stages: [{ kind: "green" as const, born: 0.5, ring }] };
    const green = { x: -130, y: 22, radius: 28, square };
    const settled: Partial<Settlement> = { canBuild: (x) => x < 100, openPlaces: [green] };
    const { boxes, gardens } = run(context({ s: 0.5, settled }), roads);
    expect(boxes.length).toBeGreaterThan(10);
    expect([...boxes, ...gardens].filter((b) => b.x >= 100)).toEqual([]);
    const corners = (b: Box) =>
      [-1, 1].flatMap((i) =>
        [-1, 1].map((j): Point => [
          b.x + b.cos * i * b.halfW - b.sin * j * b.halfD,
          b.y + b.sin * i * b.halfW + b.cos * j * b.halfD,
        ]),
      );
    const onGreen = [...boxes, ...gardens].filter((b) => corners(b).some(([x, y]) => pointInRing(ring, x, y)));
    expect(onGreen).toEqual([]);
  });

  it("takes plot size, spacing and open ground from the quarter, with a great house now and then", () => {
    // Bug: every quarter alike, so the town reads as one grid.
    const roads = [road("a", [[-2000, 0], [2000, 0]])];
    const ground: Ground = { ...testGround(), bounds: { x0: -3000, y0: -3000, x1: 3000, y1: 3000 } };
    const houses = (quarter: Partial<Quarter>) =>
      run(context({ s: 0.5, ground, settled: { quarter: () => ({ ...plain, ...quarter }) } }), roads).buildings;
    const widths = (quarter: Partial<Quarter>) => houses(quarter).map((b) => 2 * boxOf(b.parts[0].ring).halfW);
    // Mid houses are 7 to 10.5 m wide before the quarter has its say.
    expect(Math.max(...widths({ plot: 1.2 }))).toBeLessThanOrEqual(10.5 * 1.2 + 0.01);
    const roomy = widths({ plot: 1.4 });
    expect(Math.min(...roomy)).toBeGreaterThan(7 * 1.4 - 0.01);
    const great = roomy.filter((w) => w > 10.5 * 1.4 + 0.01).length / roomy.length;
    expect(great).toBeGreaterThan(0.01);
    expect(great).toBeLessThan(0.09);
    expect(houses({ gap: 1.6 }).length).toBeLessThan(houses({}).length);
    expect(houses({ open: 0.25 }).length).toBeLessThan(houses({}).length * 0.9);
  });
});
