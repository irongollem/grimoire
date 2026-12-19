import { describe, expect, it, vi } from "vitest";
import { rankClock } from "@/mapwright/lib/town/clock";
import { generateTown } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { defaultOrderFor, populationAt, roadRunsAt, sheetFor, townAt } from "@/mapwright/lib/town/view";
import { NEVER } from "@/mapwright/public/town";
import type { Lot, Road, TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

function town(over: Partial<TownModel> = {}): TownModel {
  const grid = { x0: 0, y0: 0, step: 1, cols: 0, rows: 0, values: [] };
  // Houses everywhere from the start, so nothing is held back for want of them (served.test.ts has that rule).
  const reach = { x0: -1000, y0: -1000, step: 100, cols: 21, rows: 21, values: Array<number>(441).fill(0) };
  return {
    crags: [],
    hilly: false,
    metresPerUnit: 1,
    bounds: { x0: -1000, y0: -1000, x1: 1000, y1: 1000 },
    centre: [0, 0],
    crossing: null,
    dwellingBorn: [],
    capacity: 0,
    roads: [],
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
    ground: { reach, height: grid, cover: grid },
    labels: [],
    notes: [],
    ...over,
  };
}

const along = (count: number): Point[] => Array.from({ length: count }, (_, i) => [i, 0]);

// A great road, so it is drawn whether or not anyone lives beside it (served.test.ts has the rest).
function road(since: Road["since"]): Road {
  return { id: "r", way: "w", kind: "arterial", points: along(since[0].length), since };
}

/** A road whose vertices are trails from these dates and never more. */
const trail = (dates: number[]) => {
  const never = dates.map(() => NEVER);
  return road([dates, never, never, never]);
};

const lot = (id: string, born: number, x: number, garden: Lot["garden"] = null): Lot => ({
  id,
  born,
  ring: [],
  frontage: [
    [x, 0],
    [x, 0],
  ],
  road: "r",
  block: null,
  ward: null,
  garden,
});

describe("populationAt", { timeout: 60_000 }, () => {
  const { dwellingBorn } = rankClock(Array.from({ length: 3100 }, (_, i) => ({ id: `h${i}`, raw: i })));
  const model = town({ dwellingBorn });

  it.each([90, 600, 2600, 20000])("shows about %i souls at the moment for %i", (souls) => {
    // Bug: the clock and the count disagree. Whole households (6.6) then tens, so at most 10 apart.
    expect(Math.abs(populationAt(model, bornForPopulation(souls)) - souls)).toBeLessThanOrEqual(10);
    const households = dwellingBorn.filter((born) => born <= bornForPopulation(souls)).length;
    expect(Math.abs(households * 6.6 - souls)).toBeLessThanOrEqual(7);
  });

  it("counts a house from the very moment it is born, and rounds to tens", () => {
    // Bug: `<` for `<=`. 4 houses at 26.4 souls round to 30, 3 at 19.8 to 20.
    const small = town({ dwellingBorn: [0.1, 0.2, 0.3, 0.4] });
    expect(populationAt(small, 0.4)).toBe(30);
    expect(populationAt(small, 0.39)).toBe(20);
  });
});

describe("townAt", { timeout: 60_000 }, () => {
  it("keeps what is born and not yet gone", () => {
    // Bug: `gone` ignored, or a split block outliving its children's birth.
    const block = (id: string, born: number, gone: number) => ({
      id,
      born,
      gone,
      ring: [
        [0, 0],
        [200, 0],
        [200, 200],
      ] as Point[],
      parent: null,
      ward: null,
      locked: false,
    });
    const dated = (born: number, gone: number) => ({ born, gone, points: [] });
    const model = town({
      blocks: [block("parent", 0.1, 0.5), block("child", 0.5, NEVER), block("later", 0.6, NEVER)],
      outskirts: {
        fields: [{ born: 0.1, gone: 0.5, ring: [], strips: [], shade: 0 }],
        hedges: [dated(0.1, 0.5), dated(0.1, NEVER)],
        trees: [1, 1, 2, 0.1, 0.5, 0, 2, 2, 2, 0.5, NEVER, 1, 3, 3, 2, NEVER, NEVER, 2],
        relief: [1, 2, 3, 4],
      },
    });
    const now = townAt(model, 0.5);
    expect(now.blocks.map((b) => b.id)).toEqual(["child"]);
    expect(now.outskirts.fields).toEqual([]);
    expect(now.outskirts.hedges).toEqual([dated(0.1, NEVER)]);
    expect(now.outskirts.trees).toEqual([2, 2, 2, 0.5, NEVER, 1]);
    expect(now.outskirts.relief).toEqual([1, 2, 3, 4]);
  });

  it("shows only the latest stage and text, and drops what has none yet", () => {
    // Bug: a shrine drawn under its temple, or an empty landmark left standing.
    const stages = [
      { born: 0.1, form: "shrine", parts: [] },
      { born: 0.4, form: "temple", parts: [] },
      { born: 0.9, form: "minster", parts: [] },
    ];
    const mark = { id: "m", kind: "temple" as const, at: [0, 0] as Point, angle: 0, radius: 1, pin: null, stages };
    const model = town({
      landmarks: [mark, { ...mark, id: "unbuilt", stages: [stages[2]] }],
      squares: [
        {
          id: "s",
          stages: [
            { born: 0.1, kind: "green", ring: [] },
            { born: 0.4, kind: "market", ring: [] },
          ],
        },
        { id: "s2", stages: [{ born: 0.9, kind: "market", ring: [] }] },
      ],
      bridges: [
        {
          id: "b",
          road: "r",
          a: [0, 0],
          b: [1, 0],
          stages: [
            { born: 0.1, kind: "ford" },
            { born: 0.4, kind: "bridge" },
          ],
        },
        { id: "b2", road: "r", a: [0, 0], b: [1, 0], stages: [{ born: 0.9, kind: "ford" }] },
      ],
      labels: [
        {
          id: "town",
          kind: "town",
          ref: "town",
          span: null,
          at: null,
          along: null,
          priority: 1,
          texts: [
            { born: 0.1, text: "Ford" },
            { born: 0.4, text: "Bridgeford" },
          ],
        },
        { id: "w", kind: "water", ref: "w", span: null, at: null, along: null, priority: 1, texts: [{ born: 0.9, text: "Mere" }] },
      ],
    });
    const now = townAt(model, 0.5);
    expect(now.landmarks.map((l) => [l.id, l.stages.map((s) => s.form)])).toEqual([["m", ["temple"]]]);
    expect(now.squares.map((s) => [s.id, s.stages.map((x) => x.kind)])).toEqual([["s", ["market"]]]);
    expect(now.bridges.map((b) => [b.id, b.stages.map((x) => x.kind)])).toEqual([["b", ["bridge"]]]);
    expect(now.labels.map((l) => l.texts.map((x) => x.text))).toEqual([["Bridgeford"]]);
  });

  it("hides what is not born: lots, gardens, houses, wings, walls, wards, households", () => {
    // Bug: a filter missing for one of these, so the future shows on the sheet.
    const part = (born: number, role: string) => ({ born, role, ring: [], ridge: along(2) as [Point, Point] });
    const house = (id: string, born: number) => ({
      id,
      born,
      lot: "a",
      use: "house" as const,
      zone: "core" as const,
      shade: 0,
      parts: [part(born, "house"), part(0.8, "wing")],
    });
    const wall = (id: string, born: number) => ({
      id,
      born,
      ring: 0,
      kind: "stone" as const,
      runs: [],
      gates: [],
      towers: [],
    });
    const model = town({
      dwellingBorn: [0.1, 0.9],
      lots: [lot("a", 0.1, 0, { ring: [], born: 0.8 }), lot("b", 0.9, 0), lot("never", NEVER, 0)],
      buildings: [house("a", 0.1), house("b", 0.9)],
      walls: [wall("in", 0.2), wall("out", 0.9)],
      wards: [
        { id: "old", born: 0.2, kind: "market", seed: [0, 0] },
        { id: "new", born: 0.9, kind: "docks", seed: [0, 0] },
      ],
    });
    const now = townAt(model, 0.5);
    expect(now.lots.map((l) => [l.id, l.garden])).toEqual([["a", null]]);
    expect(now.buildings.map((b) => [b.id, b.parts.map((p) => p.role)])).toEqual([["a", ["house"]]]);
    expect(now.walls.map((w) => w.id)).toEqual(["in"]);
    expect(now.wards.map((w) => w.id)).toEqual(["old"]);
    expect(now.dwellingBorn).toEqual([0.1]);
    expect(townAt(model, 1).lots.map((l) => l.id)).toEqual(["a", "b"]);
  });

  it("never points a lot or a block at a ward that is not there yet", () => {
    // Bug: houses older than their ward keep its id, so a reader of the moment finds no such ward.
    const model = generateTown({
      seed: 7,
      strokes: [],
      pins: [],
      population: 2600,
      order: null,
      sprawl: 0.5,
      fortification: 0.5,
      greenery: 0.5,
      locks: [],
    });
    let unborn = 0;
    let dangling = 0;
    let lost = 0;
    for (let step = 0; step <= 40; step++) {
      const t = step / 40;
      const now = townAt(model, t);
      const live = new Set(now.wards.map((w) => w.id));
      const full = new Map([...model.lots, ...model.blocks].map((e) => [e.id, e.ward]));
      for (const entry of [...now.lots, ...now.blocks]) {
        if (entry.ward !== null && !live.has(entry.ward)) dangling++;
        const own = full.get(entry.id);
        if (own && !live.has(own)) unborn++;
        if (own && live.has(own) && entry.ward !== own) lost++;
      }
    }
    expect({ dangling, lost }).toEqual({ dangling: 0, lost: 0 });
    // The town does have houses older than their wards, or this proves nothing.
    expect(unborn).toBeGreaterThan(0);
  });

  it("splits a road where a stretch is not yet built and drops lone points", () => {
    // Bug: a straight line drawn across the gap, a one point road, or two pieces sharing an id.
    const model = town({ roads: [trail([0.1, 0.1, 0.9, 0.1, 0.9, 0.1, 0.1, 0.1])] });
    const pieces = townAt(model, 0.5).roads;
    expect(pieces.map((r) => [r.id, r.points.map((p) => p[0])])).toEqual([
      ["r", [0, 1]],
      ["r:1", [5, 6, 7]],
    ]);
    expect(pieces[1].since[0]).toEqual([0.1, 0.1, 0.1]);
    expect(pieces[1].since[3]).toEqual([NEVER, NEVER, NEVER]);
  });

  it("leaves the grown model as it was", () => {
    // Bug: stages or parts cut in place, so sliding back up loses history.
    const model = town({
      roads: [trail([0.1, 0.9, 0.1, 0.1])],
      lots: [lot("a", 0.1, 0, { ring: [], born: 0.8 })],
      squares: [{ id: "s", stages: [{ born: 0.9, kind: "green", ring: [] }] }],
      dwellingBorn: [0.1, 0.9],
    });
    const before = structuredClone(model);
    townAt(model, 0.5);
    expect(model).toEqual(before);
  });
});

describe("roadRunsAt", { timeout: 60_000 }, () => {
  it("classes a stretch by what both its ends have reached and merges neighbours", () => {
    // Bug: one end's class used for the segment, runs not merged, or unbuilt ground drawn.
    const built = [0.1, 0.1, 0.1, 0.1, 0.9, 0.1, 0.1];
    const lane = [0.2, 0.2, 0.2, 0.9, 0.9, 0.9, 0.9];
    const never = built.map(() => NEVER);
    const runs = roadRunsAt(road([built, lane, never, never]), 0.5);
    expect(runs.map((r) => [r.roadClass, r.points.map((p) => p[0])])).toEqual([
      ["lane", [0, 1, 2]],
      ["trail", [2, 3]],
      ["trail", [5, 6]],
    ]);
  });
});

describe("sheetFor", { timeout: 60_000 }, () => {
  // Both in the village band (born 0.3 is about 720 souls), where the frame is the wide one.
  const lots = [lot("near", 0.1, 300), lot("far", 0.3, -600)];

  it("frames a village on the lots that exist, never narrower than a hamlet's sheet", () => {
    // Bug: unbuilt lots widen the sheet, or the village frame changed. 2.4 * 300 + 160 = 880 and 2.4 * 600 + 160 = 1600.
    const model = town({ lots });
    expect(sheetFor(model, 0, 1).width).toBe(420);
    expect(sheetFor(model, 0.2, 1).width).toBeCloseTo(880);
    expect(sheetFor(model, 0.3, 1).width).toBeCloseTo(1600);
  });

  it("does not widen for a farm far out", () => {
    // Bug: one farm down a road shows a hamlet from a city's height.
    const farm = { id: "h", lot: "far", use: "farm" as const, zone: "farm" as const, parts: [], shade: 0, born: 0 };
    expect(sheetFor(town({ lots, buildings: [farm] }), 0.3, 1).width).toBeCloseTo(880);
  });

  it("fills a city's sheet with the built and walled area, a little countryside round it", () => {
    // Bug: the sheet keeps the wide frame, so the city is half of it. The lots span 1000 x 600 m and the wall
    // reaches 700 m out in x: the box is 1400 x 600, and a 1.5 sheet needs max(1400, 900) * 1.12 = 1568.
    const wall = {
      id: "w",
      born: 0.5,
      ring: 1,
      kind: "stone" as const,
      runs: [[[-700, 0], [700, 0]]] as Point[][],
      gates: [],
      towers: [],
    };
    const tall = (id: string, x: number, y: number): Lot => ({ ...lot(id, 0.5, x), frontage: [[x, y], [x, y]] });
    const model = town({ lots: [tall("a", -500, -300), tall("b", 500, 300)], walls: [wall] });
    const view = sheetFor(model, 0.9, 1.5);
    expect(view.width).toBeCloseTo(1568);
    expect(view.cx).toBeCloseTo(0);
    expect(view.cy).toBeCloseTo(0);
  });

  it("eases out to a wall ring over the steps before it, and ignores it long before", () => {
    // Bug: the sheet jumps from 672 to 1792 m in one slider step when the ring goes up, or widens far too early.
    const ring = (n: number, born: number, r: number) => ({
      id: `w${n}`,
      born,
      ring: n,
      kind: "stone" as const,
      runs: [[[-r, 0], [r, 0]]] as Point[][],
      gates: [],
      towers: [],
    });
    const born = bornForPopulation(20000);
    const model = town({ lots: [lot("a", 0.1, 100)], walls: [ring(0, 0.6, 300), ring(1, born, 800)] });
    const width = (souls: number) => sheetFor(model, bornForPopulation(souls), 1).width;
    expect(sheetFor(model, 0.8, 1).width).toBeCloseTo(600 * 1.12);
    expect(width(20000)).toBeCloseTo(1600 * 1.12);
    expect(width(19900)).toBeCloseTo((1600 * 1.12) / 1.04);
    expect(width(19800)).toBeCloseTo((1600 * 1.12) / 1.04 ** 2);
  });

  it("shows a house born between two slider stops from the moment it is born", () => {
    // Bug: a moment between stops framed as the earlier stop, which cuts the newest houses off. 2.4 * 500 + 160.
    const born = bornForPopulation(625);
    const model = town({ lots: [lot("a", 0.1, 100), lot("b", born, 500)] });
    expect(sheetFor(model, born, 1).width).toBeCloseTo(1360);
  });

  it("closes in without a jump across the village and town band edge, and across the city edge", () => {
    // Bug: a switch of frame at 1,000 souls, so the picture jumps as the slider passes it.
    const lotsAt = Array.from({ length: 40 }, (_, i) => lot(`l${i}`, 0.05 + i * 0.02, 20 * i));
    const model = town({ lots: lotsAt });
    for (const souls of [1000, 5000]) {
      const before = sheetFor(model, bornForPopulation(souls - 1), 1.5);
      const after = sheetFor(model, bornForPopulation(souls + 1), 1.5);
      expect(Math.abs(after.width - before.width) / before.width).toBeLessThan(0.01);
      expect(Math.abs(after.cx - before.cx)).toBeLessThan(5);
    }
  });

  it("leans 35% of the way to the crossing", () => {
    const view = sheetFor(town({ centre: [100, 0], crossing: [200, -100] }), 0, 1.5);
    expect(view.cx).toBeCloseTo(135);
    expect(view.cy).toBeCloseTo(-35);
  });

  it("stays inside the sheet the town was made on", () => {
    // Bug: a corner town or a very wide screen shows ground that does not exist.
    const corner = sheetFor(town({ centre: [990, 990] }), 0, 2);
    expect(corner).toEqual({ cx: 790, cy: 895, width: 420 });
    const wide = town({ lots: [lot("edge", 0, 900)] });
    expect(sheetFor(wide, 0, 1).width).toBe(2000);
    expect(sheetFor(wide, 0, 0.5).width).toBe(1000);
  });
});

describe("defaultOrderFor", { timeout: 60_000 }, () => {
  it.each([
    [149, 0.2],
    [150, 0.3],
    [1000, 0.4],
    [5000, 0.55],
  ])("%i souls straighten to %f", (souls, order) => {
    // Bug: a band's value swapped with its neighbour's.
    expect(defaultOrderFor(souls)).toBe(order);
  });
});
