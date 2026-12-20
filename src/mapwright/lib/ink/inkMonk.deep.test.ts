import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { describe, expect, it, vi } from "vitest";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkStanding, planTown, standingLayout } from "@/mapwright/lib/ink/inkMonk";
import { createOpList, spyPen } from "@/mapwright/lib/ink/opList";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { Brush, DrawInput, Op, OpSink, Pen } from "@/mapwright/lib/ink/types";
import { generateTown } from "@/mapwright/lib/town/generate";
import { houseCentre, monkRadius } from "@/mapwright/lib/ink/monkSelect";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { roadRunsAt, sheetFor, townAt } from "@/mapwright/lib/town/view";
import { NEVER, ROAD_CLASSES, type TownModel } from "@/mapwright/public/town";
import type { View } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const SIZE = { width: 1600, height: 1131 };

const noBrush: Brush = { wash: () => {}, flush: () => {} };

function inputOf(town: TownModel, t: number, view: View, seed: number, pen: Pen = spyPen(), brush: Brush = noBrush): DrawInput {
  return { town, t, sheet: makeSheet(view, SIZE, seed), hand: HAND_SPECS.monk, mood: moodSpec(DEFAULT_MOOD, HAND_SPECS.monk), culture: "human", decline: "none", pen, brush, furniture: proceduralFurniture };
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

  it("stands each warehouse of a quay and nothing else of the docks", () => {
    // Bug: warehouses left flat in a standing town, or every jetty and boat stood up as a building.
    const model = townAt(smallTown(), 1);
    const part = (role: string, x: number) => ({ role, ring: [[x, -5], [x + 14, -5], [x + 14, 1], [x, 1]] as [number, number][], ridge: [[x, -2], [x + 14, -2]] as [[number, number], [number, number]], born: 0 });
    const parts = [part("warehouse", 40), part("warehouse", 60), part("jetty", 80)];
    model.landmarks = [{ id: "d", kind: "docks", at: [50, 0], angle: 0, radius: 34, pin: null, stages: [{ born: 0, form: "quay", parts }] }];
    const stood = standingLayout(inputOf(model, 1, TEST_VIEW, TEST_SEED)).filter((s) => s.kind === "landmark");
    expect(stood.map((s) => s.id).sort()).toEqual(["landmark:d:0", "landmark:d:1"]);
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

  it("keeps a pale gap between the houses of a city and its streets", () => {
    // Bug: the gap each side of a street at a city's height gone (STREET_GAP 0), so the roofs ran right up to
    // the road's fill. Measured at 20,000 souls over every street sample: none within 4 sheet units of a house's
    // walls, and the gap is what keeps it so.
    const { town, t, input } = at(20000);
    const { sheet } = input;
    const houses = standingLayout(input).filter((s) => s.kind === "house");
    let samples = 0;
    let close = 0;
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
            const gap = (h: (typeof houses)[number]) => Math.hypot(Math.max(h.box.x0 - x, 0, x - h.box.x1), Math.max((h.box.y0 + h.box.y1) / 2 - y, 0, y - h.box.y1));
            if (houses.some((h) => gap(h) < 4)) close++;
          }
        }
      }
    }
    expect(samples).toBeGreaterThan(1000);
    expect(close / samples).toBeLessThanOrEqual(0.02);
  });

  it("stands or washes every house in view: none is left out of both", () => {
    // Bug: an elder that would not clear an avenue or a wall was dropped from the standing houses and skipped by
    // the wash too, so its frontage read as empty ground (seed 7: 11 of 267 at 2,800 souls, 240 of 1,535 at 50,000).
    for (const souls of [2800, 7200, 20000]) {
      const { town, input } = at(souls);
      const plan = planTown(input);
      const stands = new Set(plan.things.filter((s) => s.kind === "house").map((s) => s.id.slice("house:".length)));
      const washed = new Set(plan.washed.map((b) => b.id));
      const seen = town.buildings.filter((b) => input.sheet.visible(houseCentre(b)[0], houseCentre(b)[1], 25));
      expect(seen.length).toBeGreaterThan(100);
      expect(seen.filter((b) => !stands.has(b.id) && !washed.has(b.id))).toEqual([]);
      expect([...stands].filter((id) => washed.has(id))).toEqual([]);
    }
  });

  it("washes the plan of every house that does not stand, in one wash", () => {
    // Bug: the wash under the elders gone, so a block read as a few lone roofs on bare ground.
    const { input } = at(7200);
    const rings: number[] = [];
    const brush: Brush = { wash: (shape, style) => void (style.id === "standing-plan" && rings.push(shape.starts.length)), flush: () => {} };
    inkStanding({ ...input, brush }, createOpList());
    expect(rings).toEqual([planTown(input).washed.length]);
    expect(rings[0]).toBeGreaterThan(300);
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

  it("draws the elders of a closer view as large as the crowd's size, without thinning them differently", () => {
    // Bug: glyphs drawn too small to crowd (CROWD 0.9 for 1.3), and a level that follows the zoom. Measured:
    // median glyph 33 units wide at this zoom, 23 with CROWD 0.9; the same houses stand either way.
    const { town, t, view, input } = at(2800);
    const close = standingLayout(inputOf(town, t, { ...view, width: view.width * 0.6 }, 7)).filter((s) => s.kind === "house");
    const widths = close.map((h) => h.box.x1 - h.box.x0).sort((a, b) => a - b);
    expect(widths[widths.length >> 1]).toBeGreaterThan(27);
    const stood = new Set(standingLayout(input).filter((s) => s.kind === "house").map((s) => s.id));
    const nearer = close.filter((s) => stood.has(s.id)).length;
    expect(nearer).toBeGreaterThan(close.length * 0.8);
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
    expect(one.layers.ink.length).toBeGreaterThan(50);
    // Every point of every op, not only their number and kind.
    expect(one.layers.ink).toEqual(two.layers.ink);
  });

  it("is cheap to run", () => {
    // Bug: per-house work growing with the town, so a city of thousands takes seconds to draw.
    const { input } = at(7200);
    const list = createOpList();
    const { standing } = inkStanding(inputOf(input.town, input.t, input.sheet.view, 7), list);
    expect(list.layers.ink.length).toBeLessThan(standing * 3);
  });
});

describe("the share of a real town the monk stands", { timeout: 60_000 }, () => {
  // One loose check on towns the generator really makes; the Monk's own rule (the share by house count, growth
  // without a house returning) is asserted on a fixed town in monkSelect.test.ts, so a generator change cannot
  // break that. The ranges are wide on purpose and justified by a clean export of HEAD (d475563f6, 17 Dec 2026),
  // share of the houses in view that stand, seeds 1456, 7, 99, 21:
  //   2,800 souls  0.614 .. 0.713   (259 .. 300 houses)
  //   7,200 souls  0.243 .. 0.340   (264 .. 368 houses)
  //   20,000 souls 0.279 .. 0.336   (846 .. 1,015 houses)
  //   50,000 souls 0.359 .. 0.368   (about 2,700 houses)
  // Since a walled core stands as densely as the streets outside (#1456), 7,200 reaches 0.46, hence its higher top.
  // A city is never thinner than a small town (the old curve gave 245 houses at 7,200 against 275 at 2,800).
  const standing = (seed: number, souls: number, model: TownModel) => {
    const t = bornForPopulation(souls);
    const town = townAt(model, t);
    const view = sheetFor(model, t, SIZE.width / SIZE.height);
    const input = inputOf(town, t, view, seed);
    const houses = standingLayout(input).filter((s) => s.kind === "house");
    const seen = town.buildings.filter((b) => input.sheet.visible(houseCentre(b)[0], houseCentre(b)[1], 25)).length;
    return { houses, share: houses.length / seen };
  };

  it("stands a town's houses in a range that reads right, and a city more than a small town, on four seeds", () => {
    for (const seed of [1456, 7, 99, 21]) {
      const model = generateTown({ seed, strokes: [], pins: [], population: 20000, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [] });
      const small = standing(seed, 2800, model);
      const city = standing(seed, 7200, model);
      const big = standing(seed, 20000, model);
      expect(small.share, `seed ${seed} at 2,800`).toBeGreaterThan(0.45);
      expect(small.share, `seed ${seed} at 2,800`).toBeLessThan(0.85);
      expect(city.share, `seed ${seed} at 7,200`).toBeGreaterThan(0.18);
      expect(city.share, `seed ${seed} at 7,200`).toBeLessThan(0.55);
      expect(big.share, `seed ${seed} at 20,000`).toBeGreaterThan(0.2);
      expect(big.share, `seed ${seed} at 20,000`).toBeLessThan(0.45);
      expect(city.houses.length, `seed ${seed}`).toBeGreaterThan(small.houses.length * 0.9);
      expect(big.houses.length, `seed ${seed}`).toBeGreaterThan(city.houses.length * 2);
    }
  });
});

describe("the walled core of a great city", () => {
  // Hills over the sea, seed 7: an old core whose streets leave a crowd's glyph almost nowhere to stand.
  const model = generateTown({ seed: 7, land: { form: "hills", sea: { bearing: 1.2, distance: 500 } }, strokes: [], pins: [], locks: [], population: 20_000, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5 });
  const t = bornForPopulation(20_000);
  const town = townAt(model, t);
  const input = inputOf(town, t, sheetFor(model, t, SIZE.width / SIZE.height), 7);
  const plan = planTown(input);
  const stood = new Set(plan.things.filter((s) => s.id.startsWith("house:")).map((s) => s.id.slice("house:".length)));
  const walls = town.walls.map((wall) => wall.runs.flat());

  it("stands a house in every walled neighbourhood that has houses", () => {
    // Bug: every elder of a neighbourhood fails the street test and nobody takes its place, so the core is bare.
    const cells = new Map<string, { houses: number; standing: number }>();
    for (const building of town.buildings) {
      const [x, y] = houseCentre(building);
      if (!walls.some((ring) => pointInRing(ring, x, y))) continue;
      const key = `${Math.floor(x / 100)},${Math.floor(y / 100)}`;
      const cell = cells.get(key) ?? { houses: 0, standing: 0 };
      cells.set(key, { houses: cell.houses + 1, standing: cell.standing + (stood.has(building.id) ? 1 : 0) });
    }
    const built = [...cells].filter(([, cell]) => cell.houses >= 10);
    expect(built.length).toBeGreaterThan(20);
    expect(built.filter(([, cell]) => cell.standing === 0)).toEqual([]);
  });

  it("stands no two houses closer than the elders keep", () => {
    // Bug: stand-ins packed into the gap, a clot of glyphs where the elders would have stood one.
    const at = town.buildings.filter((b) => stood.has(b.id)).map(houseCentre);
    const apart = monkRadius(plan.level);
    let closest = Infinity;
    for (const [i, [x, y]] of at.entries()) {
      for (const [u, v] of at.slice(i + 1)) closest = Math.min(closest, Math.hypot(x - u, y - v));
    }
    expect(closest).toBeGreaterThanOrEqual(apart);
  });

  it("stands the walled core nearly as thick as the ground outside it", () => {
    // Bug (#1456, M2h): the core's narrow streets refuse the elders, so it reads half as built as its suburbs.
    const perHectare = (within: boolean): number => {
      const ground = new Set<string>();
      let standing = 0;
      for (const building of town.buildings) {
        const [x, y] = houseCentre(building);
        if (walls.some((ring) => pointInRing(ring, x, y)) !== within) continue;
        // Built ground, in quarter hectares.
        ground.add(`${Math.floor(x / 50)},${Math.floor(y / 50)}`);
        if (stood.has(building.id)) standing++;
      }
      return standing / (ground.size / 4);
    };
    expect(perHectare(true)).toBeGreaterThan(0.7 * perHectare(false));
  });
});
