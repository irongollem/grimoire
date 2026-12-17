import { describe, expect, it } from "vitest";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkStanding, standingLayout } from "@/mapwright/lib/ink/inkMonk";
import { createOpList, spyPen } from "@/mapwright/lib/ink/opList";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { Brush, DrawInput, Op, OpSink, Pen } from "@/mapwright/lib/ink/types";
import { generateTown } from "@/mapwright/lib/town/generate";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { roadRunsAt, sheetFor, townAt } from "@/mapwright/lib/town/view";
import { NEVER, ROAD_CLASSES, type TownModel } from "@/mapwright/public/town";
import type { View } from "@/mapwright/public/types";

const SIZE = { width: 1600, height: 1131 };

const noBrush: Brush = { wash: () => {}, flush: () => {} };

function inputOf(town: TownModel, t: number, view: View, seed: number, pen: Pen = spyPen(), brush: Brush = noBrush): DrawInput {
  return { town, t, sheet: makeSheet(view, SIZE, seed), hand: HAND_SPECS.monk, pen, brush, furniture: proceduralFurniture };
}

/** The shared fixture with what the standing pass reads made explicit: six numbers a tree, a kind on every wall. */
function smallTown(): TownModel {
  const base = testTown();
  // A clump of three woodland trees, which the ground masses, and one standing alone.
  base.outskirts.trees = [150, -110, 4, 0, NEVER, 0, 157, -108, 4, 0, NEVER, 0, 153, -102, 3.5, 0, NEVER, 0, -60, 130, 3, 0, NEVER, 1];
  for (const wall of base.walls) Object.assign(wall, { kind: "stone" });
  // A house over the first, so that two glyphs have to be drawn one after the other.
  const [first] = base.buildings;
  base.buildings.push({
    ...first,
    id: "b-over",
    parts: first.parts.map((part) => ({ ...part, ring: part.ring.map(([x, y]): [number, number] => [x + 2, y + 1]) })),
  });
  return base;
}

describe("the standing town of a small map", () => {
  const town = townAt(smallTown(), 1);
  const input = inputOf(town, 1, TEST_VIEW, TEST_SEED);

  it("stands every house, the temple, each gatehouse and tower and the lone tree but no wood, back to front", () => {
    // Bug: a thing left out of the one pass, so it is drawn on top of what should hide it; or a wood stood twice.
    const things = standingLayout(input);
    const count = (kind: string) => things.filter((s) => s.kind === kind).length;
    expect([count("house"), count("landmark"), count("gatehouse"), count("tower"), count("tree")]).toEqual([9, 1, 4, 4, 1]);
    const keys = things.map((s) => [s.y, s.x]);
    expect(keys).toEqual([...keys].sort((a, b) => a[0] - b[0] || a[1] - b[1]));
  });

  it("stands no tower or gatehouse on a palisade, and the same wall of stone does", () => {
    // Bug: stone towers standing on a ring of timber stakes.
    const palisade = smallTown();
    Object.assign(palisade.walls[0], { kind: "palisade" });
    const things = standingLayout(inputOf(townAt(palisade, 1), 1, TEST_VIEW, TEST_SEED));
    expect(things.filter((s) => s.kind === "tower" || s.kind === "gatehouse")).toHaveLength(0);
    expect(things.filter((s) => s.kind === "house")).toHaveLength(9);
  });

  it("stands the towers of any number of wall rings", () => {
    // Bug: a case for the outer ring only, so a third wall of a big city had no towers.
    const walled = smallTown();
    for (const ring of [1, 2, 3]) {
      const grown = walled.walls[0];
      walled.walls.push({
        ...grown,
        id: `wall${ring}`,
        ring,
        towers: grown.towers.map(([x, y]): [number, number] => [x * (1 + ring / 3), y * (1 + ring / 3)]),
        gates: [],
      });
    }
    const things = standingLayout(inputOf(townAt(walled, 1), 1, { ...TEST_VIEW, width: 700 }, TEST_SEED));
    expect(things.filter((s) => s.kind === "tower").length).toBeGreaterThanOrEqual(8);
  });

  it("stands the towers of a curtain wall round a keep, and none on its palisade", () => {
    // Bug: a castle whose curtain wall was drawn flat, without the towers that stand on it.
    const keep = (kind: "curtain" | "palisade") => {
      const base = smallTown();
      const [temple] = base.landmarks;
      const ring: [number, number][] = [[-100, -60], [-60, -60], [-60, -30], [-100, -30]];
      base.landmarks.push({
        ...temple,
        id: "keep1",
        kind: "keep",
        at: [-80, -45],
        radius: 30,
        stages: [{ born: 0, form: "keep", parts: temple.stages[0].parts, enclosure: { kind, ring, towers: kind === "curtain" ? ring : [] } }],
      });
      return standingLayout(inputOf(townAt(base, 1), 1, TEST_VIEW, TEST_SEED)).filter((s) => s.id.startsWith("tower:keep1"));
    };
    expect(keep("curtain")).toHaveLength(4);
    expect(keep("palisade")).toHaveLength(0);
  });

  it("lifts each footprint off the ink before the things that stand in front are drawn", () => {
    // Bug: an erase pushed after the batch it belongs to, so the back house was drawn over the front one.
    const events: string[] = [];
    const pen = spyPen();
    const flush = pen.flush;
    pen.flush = (sink, layer) => {
      events.push("flush");
      flush(sink, layer);
    };
    const sink: OpSink = { push: (_layer, op: Op) => events.push(op.t === "fill" && op.erase ? "erase" : "other") };
    const { standing } = inkStanding(inputOf(town, 1, TEST_VIEW, TEST_SEED, pen), sink);
    expect(standing).toBeGreaterThan(9);
    const run = events.filter((e) => e !== "other").filter((e, i, all) => e !== all[i - 1]);
    // The ground flush comes first; then every batch is an erase followed by its ink, and the abutting
    // houses and their neighbours force more than one batch.
    expect(run.slice(1, 5)).toEqual(["erase", "flush", "erase", "flush"]);
  });

  it("writes only to the ink layer, and the wash goes through the brush", () => {
    // Bug: a wall of colour pushed onto the ink canvas, which the paint then could not change.
    const list = createOpList();
    const pen = spyPen();
    inkStanding(inputOf(town, 1, TEST_VIEW, TEST_SEED, pen), list);
    const used = Object.entries(list.layers).filter(([, ops]) => ops.length > 0).map(([layer]) => layer);
    expect(used).toEqual(["ink"]);
    expect(list.layers.ink.some((op) => op.t === "fill" && op.erase)).toBe(true);
  });
});

describe("a grown city", { timeout: 60_000 }, () => {
  const model = generateTown({
    seed: 7,
    strokes: [],
    pins: [],
    population: 7200,
    order: null,
    sprawl: 0.5,
    fortification: 0.5,
    greenery: 0.5,
    locks: [],
  });
  const lots = new Map(model.lots.map((l) => [l.id, l]));
  const lotOf = new Map(model.buildings.map((b) => [b.id, lots.get(b.lot)]));

  const at = (souls: number) => {
    const t = bornForPopulation(souls);
    const town = townAt(model, t);
    const view = sheetFor(model, t, SIZE.width / SIZE.height);
    return { t, town, view, input: inputOf(town, t, view, 7) };
  };

  it.each([2800, 7200])("keeps the streets of %i souls readable", (souls) => {
    // Bug: the clogged city, houses standing on the streets so no way through reads.
    // Measured on the lower half of each glyph, its walls: a roof leaning over a street from the side of it is how
    // a crowd is drawn, and counting roofs would force the houses back apart into scattered huts.
    const { t, town, input } = at(souls);
    const things = standingLayout(input);
    const { sheet } = input;
    let samples = 0;
    let blocked = 0;
    for (const road of town.roads) {
      for (const run of roadRunsAt(road, t)) {
        if (ROAD_CLASSES.indexOf(run.roadClass) < 2) continue;
        for (let i = 0; i + 1 < run.points.length; i++) {
          const [a, b] = [run.points[i], run.points[i + 1]];
          const steps = Math.max(1, Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3));
          for (let s = 0; s < steps; s++) {
            const x = sheet.x(a[0] + ((b[0] - a[0]) * s) / steps);
            const y = sheet.y(a[1] + ((b[1] - a[1]) * s) / steps);
            if (x < 0 || y < 0 || x > sheet.width || y > sheet.height) continue;
            samples++;
            if (things.some((h) => h.kind === "house" && x >= h.box.x0 && x <= h.box.x1 && y >= (h.box.y0 + h.box.y1) / 2 && y <= h.box.y1)) blocked++;
          }
        }
      }
    }
    expect(samples).toBeGreaterThan(50);
    expect(blocked / samples).toBeLessThanOrEqual(0.06);
  });

  it("keeps every house of a crowd off every wall ring, the inner ones too", () => {
    // Bug: the inner rings buried under the roofs of the crowd, so only the outer wall read at 50,000 souls.
    const { town, input } = at(20000);
    const { sheet } = input;
    const things = standingLayout(input).filter((h) => h.kind === "house");
    let samples = 0;
    let buried = 0;
    for (const wall of town.walls) {
      if (wall.kind !== "stone") continue;
      for (const run of wall.runs) {
        for (let i = 0; i + 1 < run.length; i++) {
          const [a, b] = [run[i], run[i + 1]];
          const steps = Math.max(1, Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
          for (let s = 0; s < steps; s++) {
            const x = sheet.x(a[0] + ((b[0] - a[0]) * s) / steps);
            const y = sheet.y(a[1] + ((b[1] - a[1]) * s) / steps);
            if (x < 0 || y < 0 || x > sheet.width || y > sheet.height) continue;
            samples++;
            if (things.some((h) => x >= h.box.x0 && x <= h.box.x1 && y >= (h.box.y0 + h.box.y1) / 2 && y <= h.box.y1)) buried++;
          }
        }
      }
    }
    expect(samples).toBeGreaterThan(50);
    expect(buried / samples).toBeLessThanOrEqual(0.03);
  });

  it("stands the great buildings a head above the houses of a crowd", () => {
    // Bug: the temple at its own scale, one more roof among thousands.
    const { town, t, view } = at(7200);
    const things = standingLayout(inputOf(town, t, { ...view, width: 3000 }, 7));
    const height = (s: (typeof things)[number]) => s.box.y1 - s.box.y0;
    const tallestHouse = Math.max(...things.filter((s) => s.kind === "house").map(height));
    const temple = things.filter((s) => s.id.startsWith("landmark:temple"));
    expect(temple.length).toBeGreaterThan(0);
    for (const s of temple) expect(height(s)).toBeGreaterThan(3 * tallestHouse);
  });

  it("keeps the towers of a distant wall apart", () => {
    // Bug: towers drawn large and thinned only by the elder radius, a picket fence round the city.
    const { town, t, view } = at(7200);
    const towers = standingLayout(inputOf(town, t, { ...view, width: 3000 }, 7)).filter((s) => s.kind === "tower");
    expect(towers.length).toBeGreaterThan(5);
    const width = towers[0].box.x1 - towers[0].box.x0;
    let nearest = Infinity;
    for (const [i, a] of towers.entries()) {
      for (const b of towers.slice(i + 1)) {
        if (a.id.split(":")[1] === b.id.split(":")[1]) nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.y - b.y));
      }
    }
    // A tower's cap is a quarter wider than its drum.
    expect(nearest).toBeGreaterThan(4 * width);
  });

  it("stands fewer, larger houses from a wide view than the town holds", () => {
    // Bug: every one of thousands of houses drawn at a size nobody can see.
    const { town, input } = at(7200);
    const houses = standingLayout(input).filter((s) => s.kind === "house");
    expect(input.sheet.view.width).toBeGreaterThan(760);
    expect(houses.length).toBeGreaterThan(40);
    // Two in three, not one in three: at the city's own frame the elders have to crowd, or the blocks read as
    // scattered huts. Seen from farther the share falls under a third.
    expect(houses.length).toBeLessThan((town.buildings.length * 2) / 3);
    const widths = houses.map((h) => h.box.x1 - h.box.x0);
    expect(Math.min(...widths)).toBeGreaterThan(18);
    const far = inputOf(town, input.t, { ...input.sheet.view, width: 3000 }, 7);
    expect(standingLayout(far).filter((s) => s.kind === "house").length).toBeLessThan(town.buildings.length / 3);
  });

  it("keeps each glyph's foot inside its own lot", () => {
    // Bug: a glyph slid off its lot to clear the street, so a house stood in a neighbour's garden.
    const { input } = at(2800);
    const things = standingLayout(input).filter((s) => s.kind === "house");
    const outside = things.filter((s) => {
      const lot = lotOf.get(s.id.slice("house:".length));
      return lot && !pointInRing(lot.ring, s.at[0], s.at[1]);
    });
    expect(things.length).toBeGreaterThan(40);
    expect(outside).toEqual([]);
  });

  it("draws the city the same way twice", () => {
    // Bug: elders or slides chosen by a running counter, so a redraw moved the houses.
    const { input } = at(2800);
    const [one, two] = [createOpList(), createOpList()];
    inkStanding(input, one);
    inkStanding(inputOf(input.town, input.t, input.sheet.view, 7), two);
    expect(one.layers.ink.length).toBe(two.layers.ink.length);
    expect(one.layers.ink.map((op) => op.t)).toEqual(two.layers.ink.map((op) => op.t));
  });

  it("is cheap to run", () => {
    // Bug: per-house work growing with the town, so a city of thousands takes seconds to draw.
    const { input } = at(7200);
    const list = createOpList();
    const { standing } = inkStanding(inputOf(input.town, input.t, input.sheet.view, 7), list);
    expect(list.layers.ink.length).toBeLessThan(standing * 3);
  });
});
