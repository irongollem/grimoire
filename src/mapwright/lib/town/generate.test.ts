/*
 * The promises of the town generator as a whole (#1456): one history per recipe, a population only picks the
 * moment, a slider only changes what it is about, and a lock holds. Geometry is compared without `born` unless
 * the date is the promise.
 */
import { describe, expect, it } from "vitest";
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { makeGround } from "@/mapwright/lib/town/ground";
import { bornForPopulation, MAX_BORN, MAX_SOULS, SOULS_PER_DWELLING } from "@/mapwright/lib/town/params";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { testGround } from "@/mapwright/lib/town/testGround";
import { populationAt, roadRunsAt, sheetFor, townAt } from "@/mapwright/lib/town/view";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { NEVER, type Road, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const recipe = (over: Partial<TownRecipe> = {}): TownRecipe => ({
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

const made = new Map<string, TownModel>();
function cached(kind: string, of: TownRecipe, make: () => TownModel): TownModel {
  const key = `${kind} ${JSON.stringify(of)}`;
  const held = made.get(key) ?? make();
  made.set(key, held);
  return held;
}
const flat = testGround();
/** On flat dry ground: cheap, for what does not depend on the land. */
const onFlat = (over: Partial<TownRecipe> = {}) => {
  const of = recipe(over);
  return cached("flat", of, () => townOnGround(of, flat));
};
/** On the recipe's own land, river and all. */
const onLand = (over: Partial<TownRecipe> = {}) => {
  const of = recipe(over);
  return cached("land", of, () => generateTown(of));
};

/** A copy without any date, so two things compare by shape alone. */
const shape = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (key, v: unknown) => (key === "born" ? undefined : v)));

/**
 * Where a line leaves another. A street joining a road puts a vertex in it without moving it, so lines are
 * compared by shape: every vertex of each lies on the other.
 */
// 0.015 m: a junction and the ends of its segment are each rounded to a centimetre.
const strays = (a: Point[], b: Point[]) => [
  ...a.filter(([x, y]) => nearestOnPolyline(b, x, y).distance > 0.015),
  ...b.filter(([x, y]) => nearestOnPolyline(a, x, y).distance > 0.015),
];
const great = (model: TownModel) => model.roads.filter((r) => r.kind === "arterial" || r.kind === "bridge");
/** The great roads that are not where they were, each with the first places it differs. */
function movedArterials(a: TownModel, b: TownModel): string[] {
  const now = new Map(great(b).map((r) => [r.id, r.points]));
  expect([...now.keys()]).toEqual(great(a).map((r) => r.id));
  return great(a).flatMap((road) => {
    const off = strays(road.points, now.get(road.id) ?? []);
    return off.length ? [`${road.id}: ${off.length} vertices off, first ${off.slice(0, 3).join(" ")}`] : [];
  });
}
const innerRuns = (model: TownModel) => model.walls.filter((w) => w.ring === 0).map((w) => w.runs);
const wallRuns = (model: TownModel) => model.walls.map((w) => [w.id, w.runs]);

/** Every segment of the standing roads. A piece's ":n" suffix depends on the moment, so it is dropped. */
const segments = (model: TownModel) =>
  new Set(
    model.roads.flatMap((road) =>
      road.points.slice(1).map((p, i) => `${road.id.split(":")[0]} ${road.points[i].join()} ${p.join()}`),
    ),
  );

const firstSegmentBorn = (road: Road) =>
  Math.min(...road.points.slice(1).map((_, i) => Math.max(road.since[0][i], road.since[0][i + 1])));

const SEEDS = [7, 11];

describe("one history per recipe", { timeout: 40_000 }, () => {
  it("draws the same model for a hamlet's and a city's population", () => {
    // Bug: a stage that sizes something by the slider, so the town redraws as it grows.
    expect(onFlat({ population: 90 })).toEqual(onFlat({ population: 20000 }));
  });

  it("only adds as the town grows, and keeps the inner wall in the city", () => {
    // Bug: something drawn for a small town that is moved or dropped in a bigger one.
    const model = onFlat();
    const moments = [90, 600, 2600, 20000].map((souls) => townAt(model, bornForPopulation(souls)));
    const lost: string[] = [];
    moments.forEach((early, i) => {
      for (const late of moments.slice(i + 1)) {
        const roads = segments(late);
        lost.push(...[...segments(early)].filter((s) => !roads.has(s)).map((s) => `road ${s}`));
        const houses = new Map(late.buildings.map((b) => [b.id, b.parts.map((p) => JSON.stringify(p.ring))]));
        for (const b of early.buildings) {
          const now = houses.get(b.id);
          if (!now || !b.parts.every((p) => now.includes(JSON.stringify(p.ring)))) lost.push(`building ${b.id}`);
        }
        for (const mark of early.landmarks) {
          const now = late.landmarks.find((m) => m.id === mark.id);
          if (!now || now.at.join() !== mark.at.join()) lost.push(`landmark ${mark.id}`);
        }
        for (const wall of early.walls) {
          const now = late.walls.find((w) => w.id === wall.id);
          if (!now || JSON.stringify(now.runs) !== JSON.stringify(wall.runs)) lost.push(`wall ${wall.id}`);
        }
      }
    });
    expect(lost.slice(0, 10)).toEqual([]);
    const [, , town, city] = moments;
    expect(innerRuns(town)).toHaveLength(1);
    expect(innerRuns(city)).toEqual(innerRuns(town));
  });

  it.each(SEEDS)("never lowers a road's class, nor raises a street more than one (seed %i)", (seed) => {
    // Bug: grading that hands out classes out of order, or turns a footpath into an avenue.
    const model = onFlat({ seed });
    const bad: string[] = [];
    for (const road of model.roads) {
      road.points.forEach((point, i) => {
        const dates = road.since.map((c) => c[i]);
        if (dates.some((d, c) => c > 0 && d < dates[c - 1])) bad.push(`${road.id}@${point} ${dates}`);
        if (dates[0] >= NEVER || road.kind === "arterial" || road.kind === "bridge") return;
        const first = dates.filter((d) => d <= dates[0]).length;
        const last = dates.filter((d) => d < NEVER).length;
        if (last - first > 1) bad.push(`${road.id}@${point} ${road.kind} ${dates}`);
      });
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });

  it.each(SEEDS)("dates every thing after what it depends on (seed %i)", (seed) => {
    // Bug: a house before its road, a wing before its house, a gap or an overlap when a block splits.
    const model = onFlat({ seed });
    const lots = new Map(model.lots.map((l) => [l.id, l]));
    const roads = new Map(model.roads.map((r) => [r.id, r]));
    const blocks = new Map(model.blocks.map((b) => [b.id, b]));
    const bad: string[] = [];
    for (const building of model.buildings) {
      if (building.parts.some((p) => p.born < building.parts[0].born)) bad.push(`wing ${building.id}`);
      const lot = lots.get(building.lot);
      if (!lot || lot.born !== building.born) bad.push(`lot ${building.id} ${lot?.born} ${building.born}`);
      const road = lot && roads.get(lot.road);
      if (!road) bad.push(`no road ${building.id} ${lot?.road}`);
      else if (lot?.garden && lot.garden.born !== lot.born) bad.push(`garden ${building.id}`);
      else if (building.born < firstSegmentBorn(road))
        bad.push(`before road ${building.id} ${building.born} < ${road.id} ${firstSegmentBorn(road)}`);
    }
    const children = model.blocks.filter((b) => b.parent !== null);
    // Splits are rare: seed 7 has some, so the rule below is not checked against nothing.
    if (seed === 7) expect(children.length).toBeGreaterThan(0);
    for (const child of children) {
      const gone = blocks.get(child.parent ?? "")?.gone;
      if (gone !== child.born) bad.push(`block ${child.id} born ${child.born}, parent gone ${gone}`);
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });

  it("lets only blocks, fields and hedges go away", () => {
    // Bug: a new kind of thing that vanishes, which the view would not cut and growth would not promise.
    const found = new Set<string>();
    const walk = (value: unknown, path: string) => {
      if (Array.isArray(value)) for (const v of value) walk(v, path);
      else if (value !== null && typeof value === "object") {
        for (const [key, v] of Object.entries(value)) {
          if (key === "gone") found.add(path);
          walk(v, path ? `${path}.${key}` : key);
        }
      }
    };
    walk(onFlat(), "");
    // Trees also go, but as the fifth number of a flat list.
    expect([...found].sort()).toEqual(["blocks", "outskirts.fields", "outskirts.hedges"]);
  });
});

describe("the bands", { timeout: 40_000 }, () => {
  const at = (seed: number, souls: number) => townAt(onFlat({ seed }), bornForPopulation(souls));

  it.each(SEEDS)("keeps a hamlet to trails and a dozen or so houses (seed %i)", (seed) => {
    // Bug: a hamlet with laid streets, or the souls per house gone wrong (90 / 6.6 = 13.6).
    const hamlet = at(seed, 90);
    const made = hamlet.roads
      .filter((r) => r.kind === "street" || r.kind === "spur")
      .filter((r) => roadRunsAt(r, bornForPopulation(90)).some((run) => run.roadClass !== "trail"));
    expect(made.map((r) => r.id)).toEqual([]);
    expect(hamlet.buildings.length).toBeGreaterThanOrEqual(12);
    expect(hamlet.buildings.length).toBeLessThanOrEqual(14);
  });

  it.each(SEEDS)("walls no village, squares a town and walls a city twice (seed %i)", (seed) => {
    // Bug: the band thresholds drifting from the clock.
    expect(at(seed, 90).walls).toEqual([]);
    expect(at(seed, 999).walls).toEqual([]);
    const town = at(seed, 2600);
    expect(town.blocks.length).toBeGreaterThan(0);
    expect(town.squares.flatMap((s) => s.stages.map((stage) => stage.kind))).toContain("market");
    const city = at(seed, 20000);
    expect(city.walls.map((w) => w.ring).sort()).toEqual([0, 1]);
    const classes = city.roads.flatMap((r) => roadRunsAt(r, bornForPopulation(20000)).map((run) => run.roadClass));
    expect(classes).toContain("avenue");
  });
});

describe("a slider changes only what it is about", { timeout: 40_000 }, () => {
  const fixed = (model: TownModel) => ({ centre: model.centre, crossing: model.crossing, water: model.water });
  const marks = (model: TownModel) => shape(model.landmarks);

  it("keeps the old town under sprawl", () => {
    // Bug: sprawl scaling the core, the river or the great roads.
    const a = onLand({ sprawl: 0.1 });
    const b = onLand({ sprawl: 0.9 });
    expect(fixed(b)).toEqual(fixed(a));
    expect(movedArterials(a, b)).toEqual([]);
    expect(innerRuns(b)).toEqual(innerRuns(a));
  });

  it("keeps the site, the great roads and the landmarks under fortification", () => {
    // Bug: the walls decided first and everything else bent round them.
    const a = onLand({ fortification: 0.39 });
    const b = onLand({ fortification: 0.41 });
    expect(fixed(b)).toEqual(fixed(a));
    expect(movedArterials(a, b)).toEqual([]);
    expect(marks(b)).toEqual(marks(a));
  });

  it("does not move the inner wall when the outer one appears", () => {
    // Bug: the inner line following the slider continuously, so it redraws at every notch.
    const a = onLand({ fortification: 0.39 });
    const b = onLand({ fortification: 0.41 });
    expect(innerRuns(a)).toHaveLength(1);
    expect(innerRuns(b)).toEqual(innerRuns(a));
  });

  it("only changes what grows with greenery", () => {
    // Bug: woods costing the routes, so the green slider moves streets.
    const a = onLand({ greenery: 0.1 });
    const b = onLand({ greenery: 0.9 });
    expect(shape(b.roads)).toEqual(shape(a.roads));
    expect(shape(b.buildings)).toEqual(shape(a.buildings));
    expect(wallRuns(b)).toEqual(wallRuns(a));
    expect(b.blocks.map((block) => block.ring)).toEqual(a.blocks.map((block) => block.ring));
  });

  it("keeps the site, the landmarks and the inner walls under order", () => {
    // Bug: the straightness of streets moving what was placed before any street.
    const a = onLand({ order: 0.1 });
    const b = onLand({ order: 0.9 });
    expect(fixed(b)).toEqual(fixed(a));
    expect(marks(b)).toEqual(marks(a));
    // The outer ring goes round what has been built, streets and all, so only the two inner rings hold.
    const inner = (model: TownModel) => wallRuns(model).filter((_, i) => model.walls[i].ring < 2);
    expect(inner(a)).toHaveLength(2);
    expect(inner(b)).toEqual(inner(a));
  });
});

describe("the DM's hand", { timeout: 40_000 }, () => {
  // Well away from the seed's landmarks and great roads, so none has to get out of the pin's way.
  const PIN: Point = [60, -300];
  const pin = { id: "p", kind: "temple" as const, x: PIN[0], y: PIN[1] };
  const sliders: Partial<TownRecipe>[] = [
    {},
    { sprawl: 0.1, fortification: 0, order: 0.9 },
    { sprawl: 0.9, fortification: 1, order: 0.1 },
  ];

  it("stands a pinned temple exactly on its pin, whatever the seed and sliders", () => {
    // Bug: the pin treated as a hint and the temple nudged to a nicer spot.
    // Each seed with its own slider set, not the full cross: nine towns took 41 s under load and tripped the limit.
    const stood = [7, 11, 23].map((seed, i) => onFlat({ ...sliders[i], seed, pins: [pin] }).landmarks.find((m) => m.pin === "p")?.at);
    expect(stood).toEqual([PIN, PIN, PIN]);
  });

  it("disturbs little away from a pinned temple", () => {
    // Bug: a pin reshuffling the whole town.
    const before = onLand();
    const after = onLand({ pins: [pin] });
    expect(after.water).toEqual(before.water);
    const others = (m: TownModel) => shape(m.landmarks.filter((mark) => mark.kind !== "temple"));
    expect(others(after)).toEqual(others(before));
    const old = before.landmarks.find((m) => m.kind === "temple");
    if (!old) throw new Error("no temple without a pin");
    const far = before.buildings.filter((b) => {
      const [x, y] = ringCentroid(b.parts[0].ring);
      return [PIN, old.at].every(([px, py]) => (x - px) * (x - px) + (y - py) * (y - py) > 150 * 150);
    });
    const now = new Set(after.buildings.map((b) => JSON.stringify(b.parts[0].ring)));
    const same = far.filter((b) => now.has(JSON.stringify(b.parts[0].ring))).length / far.length;
    expect(same, `of ${far.length} far buildings`).toBeGreaterThan(0.9);
  });

  it("takes a brushed river in place of its own, and builds no house in it", () => {
    // Bug: the proposed river kept beside the brushed one, or houses placed without asking the water.
    const of = recipe({
      strokes: [{ id: "mine", kind: "river", paths: [[[-900, 180], [0, 80], [900, 190]]], radius: 18 }],
    });
    const model = onLand({ strokes: of.strokes });
    const rivers = model.water.filter((w) => w.kind === "river");
    expect(rivers.length).toBeGreaterThan(0);
    expect(rivers.map((w) => w.source)).toEqual(rivers.map(() => "brush"));
    const ground = makeGround(of);
    const wet = model.buildings.filter((b) =>
      b.parts.some((p) => p.ring.some(([x, y]) => ground.waterGap(x, y) <= 0)),
    );
    expect(wet.map((b) => b.id)).toEqual([]);
  });
});

describe("the model as data", { timeout: 40_000 }, () => {
  it("survives a JSON round trip", () => {
    // Bug: a -0, NaN, Infinity or typed array that changes on its way out of the worker.
    const model = onLand();
    expect(JSON.parse(JSON.stringify(model))).toEqual(model);
  });

  it("makes a city of 50,000 in a few seconds", () => {
    // Bug: a quadratic search slipping into a stage.
    const start = performance.now();
    generateTown(recipe({ seed: 31, population: 20000 }));
    expect(performance.now() - start).toBeLessThan(12000);
  });
});

/** Every number under a key of the given names, wherever it sits in the model. */
function underKeys(value: unknown, names: ReadonlySet<string>, out: number[] = [], inside = false): number[] {
  if (typeof value === "number") {
    if (inside) out.push(value);
  } else if (Array.isArray(value)) {
    for (const entry of value) underKeys(entry, names, out, inside);
  } else if (value !== null && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) underKeys(entry, names, out, inside || names.has(key));
  }
  return out;
}

describe("a city of 50,000", { timeout: 60_000 }, () => {
  it("grows past 20,000 souls on flat ground, up to the largest town", () => {
    // Bug: the spatial limits (streets, houses, sheet) stop the town where 20,000 souls once ended.
    const model = onFlat();
    expect(model.capacity).toBeGreaterThan(45000);
    expect(model.capacity).toBeLessThanOrEqual(MAX_SOULS);
    expect(model.dwellingBorn).toHaveLength(Math.round(model.capacity / SOULS_PER_DWELLING));
    expect(model.dwellingBorn.filter((born) => born > 1).length).toBeGreaterThan(3000);
    expect(populationAt(model, MAX_BORN)).toBeGreaterThan(45000);
  });

  it("is framed whole by the sheet, and the sheet is no wider than the ground", () => {
    // Bug: a sheet sized for 20,000 souls, so the city's far streets sit outside the frame or the sheet leaves the ground.
    const model = onFlat();
    const view = sheetFor(model, MAX_BORN, 16 / 9);
    const { x0, x1 } = model.bounds;
    expect(view.width).toBeGreaterThan(2500);
    expect(view.cx - view.width / 2).toBeGreaterThanOrEqual(x0);
    expect(view.cx + view.width / 2).toBeLessThanOrEqual(x1);
    const far = Math.max(...model.lots.map((lot) => Math.hypot(lot.frontage[0][0] - view.cx, lot.frontage[0][1] - view.cy)));
    expect(far).toBeLessThan(view.width);
  });

  it("grows past 20,000 souls on its own land too, river and woods in the way", () => {
    // Bug: water and woods eat the room that the flat test has, and the city stops short.
    const model = onLand({ seed: 11 });
    expect(model.capacity).toBeGreaterThan(40000);
  });

  it("dates nothing past the end of the born clock, bar what never happens", () => {
    // Bug: a date above MAX_BORN that is not NEVER, or a check against 1 that drops what is born after 20,000.
    const model = onFlat({ fortification: 1 });
    const dates = underKeys(model, new Set(["born", "gone", "since", "dwellingBorn"]));
    expect(dates.length).toBeGreaterThan(10000);
    expect(dates.filter((date) => date > MAX_BORN && date !== NEVER)).toEqual([]);
    expect(Math.max(...dates.filter((date) => date !== NEVER))).toBeGreaterThan(1.2);
  });

  it("keeps the ring of walls and the names born after 20,000", () => {
    // Bug: names and grading that read "born > 1" as never, so a late street has no name or class.
    const model = onFlat({ fortification: 1, seed: 11 });
    const late = model.roads.flatMap((road) => road.since.flat()).filter((date) => date > 1 && date < NEVER);
    expect(late.length).toBeGreaterThan(0);
    const outer = model.walls.find((wall) => wall.ring === 2);
    expect(outer && outer.born).toBeGreaterThan(1);
    expect(outer && outer.born).toBeLessThanOrEqual(MAX_BORN);
    const named = model.labels.filter((label) => label.kind === "street" && label.texts.some((t) => t.born > 1));
    expect(named.length).toBeGreaterThan(0);
  });
});

describe("the model's lengths", { timeout: 60_000 }, () => {
  /** Metres, as the model keeps them: not a date, an angle, a shade or a grid already tidied. */
  const NOT_METRES = new Set(["born", "gone", "since", "dwellingBorn", "drawn", "fronted", "angle", "shade", "ground", "trees", "relief"]);
  function lengths(value: unknown, out: number[] = []): number[] {
    if (typeof value === "number") out.push(value);
    else if (Array.isArray(value)) for (const entry of value) lengths(entry, out);
    else if (value !== null && typeof value === "object") {
      for (const [key, entry] of Object.entries(value)) if (!NOT_METRES.has(key)) lengths(entry, out);
    }
    return out;
  }

  it("are rounded to a centimetre, and a second pass moves nothing", () => {
    // Bug: a model ten megabytes the heavier for coordinates nobody can see, or a rounding that is not stable.
    const model = onFlat();
    const all = lengths(model);
    expect(all.length).toBeGreaterThan(100000);
    expect(all.filter((v) => Math.abs(v * 100 - Math.round(v * 100)) > 1e-6)).toEqual([]);
    expect(all.some((v) => Object.is(v, -0))).toBe(false);
  });

  it("leave a pin where the DM put it", () => {
    // Bug: a pin held exactly is rounded with the rest, and the gate drifts off it.
    const model = onFlat({ pins: [{ id: "g1", kind: "gate", x: -158.12261081631507, y: 271.4290503730494 }] });
    const gates = model.walls.flatMap((wall) => wall.gates).filter((gate) => gate.pin === "g1");
    expect(gates.map((gate) => gate.at)).toEqual([[-158.12261081631507, 271.4290503730494]]);
  });
});
