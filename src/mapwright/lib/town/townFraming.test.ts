/*
 * The big-town promises that only the whole pipeline can keep (#1456): the sheet is filled by the built and
 * walled area, a grown city earns its wall rings, and a district's name stays on its own ground.
 */
import { describe, expect, it } from "vitest";
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { pointInRing, segmentHit } from "@/mapwright/lib/town/geom";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { makeGround } from "@/mapwright/lib/town/ground";
import type { Ground } from "@/mapwright/lib/town/stageTypes";
import { bornForPopulation, MAX_BORN, SOULS_PER_DWELLING, tune } from "@/mapwright/lib/town/params";
import { SLIDER_STEPS, soulsAtSlider } from "@/mapwright/lib/town/populationScale";
import { testGround } from "@/mapwright/lib/town/testGround";
import { PAINT_REACH, sheetFor, townAt } from "@/mapwright/lib/town/view";
import { TREE_KINDS, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

const recipe = (over: Partial<TownRecipe> = {}): TownRecipe => ({
  seed: 1,
  strokes: [],
  pins: [],
  population: 50000,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
  ...over,
});

/** Every population the slider can stop at. */
const SLIDER_SOULS = [...new Set(Array.from({ length: SLIDER_STEPS + 1 }, (_, i) => soulsAtSlider(i)))];
const flat = testGround();
const onFlat = (over: Partial<TownRecipe> = {}) => townOnGround(recipe(over), flat);

/**
 * The non-farm lots born by `t` and the outermost wall standing, as one box. A house more than 80 m farther from
 * the centre than any point of the outer ring is a suburb of its own, and not part of what the sheet must hold.
 */
function built(model: TownModel, t: number) {
  const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
  const walls = model.walls.filter((w) => w.born <= t);
  const outer = Math.max(...walls.map((w) => w.ring), -1);
  const [cx, cy] = model.centre;
  const away = (p: Point) => Math.hypot(p[0] - cx, p[1] - cy);
  const outerPoints = model.walls.filter((w) => w.ring === 2).flatMap((w) => w.runs.flat());
  const most = outerPoints.length > 0 ? Math.max(...outerPoints.map(away)) + 80 : Infinity;
  const points: Point[] = [
    ...model.lots.filter((l) => l.born <= t && !farms.has(l.id) && away(l.frontage[0]) <= most).flatMap((l) => l.frontage),
    ...walls.filter((w) => w.ring === outer).flatMap((w) => w.runs.flat()),
  ];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

describe("the sheet of a town and a city", { timeout: 120_000 }, () => {
  const cases = [
    [1, 20000],
    [2, 50000],
    [3, 50000],
    [4, 3000],
    [5, 2200],
  ] as const;
  it.each(cases)("seed %i at %i souls is filled by what is built, and holds all of it", (seed, souls) => {
    // Bug: the sheet frames the whole outskirts, so the built city is about half the width; or it is cut so
    // tight that a wall or a street leaves the frame. A round town in a 1:1 sheet has the box at about 89% of it.
    const model = onFlat({ seed, population: souls });
    const t = bornForPopulation(souls);
    const box = built(model, t);
    for (const aspect of [1, 1.5]) {
      const view = sheetFor(model, t, aspect);
      const height = view.width / aspect;
      expect(box.x0).toBeGreaterThanOrEqual(view.cx - view.width / 2);
      expect(box.x1).toBeLessThanOrEqual(view.cx + view.width / 2);
      expect(box.y0).toBeGreaterThanOrEqual(view.cy - height / 2);
      expect(box.y1).toBeLessThanOrEqual(view.cy + height / 2);
      const share = Math.max((box.x1 - box.x0) / view.width, (box.y1 - box.y0) / height);
      expect(share).toBeGreaterThanOrEqual(0.8);
      if (aspect === 1) expect((box.x1 - box.x0) / view.width).toBeGreaterThanOrEqual(0.55);
    }
  });

  it("frames a village on its houses as before, but for easing into a house built far out", () => {
    // Bug: the tight frame reaching below 1,000 souls, or easing that widens a village for no jump to come.
    // A village on its own is 2.4 * reach + 160 wide; a later, wider stop is approached by 4% a step.
    const model = onFlat({ seed: 1, population: 600 });
    const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
    const stops = SLIDER_SOULS.filter((souls) => souls >= 150 && souls < 1000);
    const alone = stops.map((souls) => {
      let reach = 0;
      for (const lot of model.lots) {
        if (lot.born > bornForPopulation(souls) || farms.has(lot.id)) continue;
        for (const [x, y] of lot.frontage) reach = Math.max(reach, Math.hypot(x - model.centre[0], y - model.centre[1]));
      }
      return Math.max(420, 2.4 * reach + 160);
    });
    let unchanged = 0;
    stops.forEach((souls, i) => {
      if (souls > 800) return;
      const eased = Math.max(...alone.slice(i).map((width, k) => width / 1.04 ** k));
      expect(sheetFor(model, bornForPopulation(souls), 1.5).width, `${souls} souls`).toBeCloseTo(eased, 6);
      if (eased === alone[i]) unchanged++;
    });
    expect(unchanged).toBeGreaterThan(40);
  });
});

describe("the sheet while the population slider is dragged", { timeout: 600_000 }, () => {
  const towns = [
    ["flat", 1],
    ["flat", 5],
    ["real", 3],
    ["real", 7],
  ] as const;
  it.each(towns)("%s ground, seed %i: it only widens, a few percent a stop, and never slides away", (ground, seed) => {
    // Bug: the map lurching while dragging: a ring widening the sheet by a quarter in one stop, the frame closing
    // in between 1,000 and 2,000 souls, or the centre moving further than the widening uncovers.
    const model = ground === "flat" ? onFlat({ seed }) : generateTown(recipe({ seed }));
    for (const aspect of [0.6, 1, 1.5]) {
      const { x0, y0, x1, y1 } = model.bounds;
      const widest = Math.min(x1 - x0, (y1 - y0) * aspect);
      const bad: string[] = [];
      let last = sheetFor(model, bornForPopulation(SLIDER_SOULS[0]), aspect);
      for (const souls of SLIDER_SOULS) {
        const t = bornForPopulation(souls);
        const view = sheetFor(model, t, aspect);
        const wider = view.width - last.width;
        if (wider < -1e-6) bad.push(`${souls}: narrows ${-wider}`);
        if (view.width > last.width * 1.04 + 1e-6) bad.push(`${souls}: widens ${view.width / last.width}`);
        // Each edge moves outwards or stays, so the earlier sheet lies inside the later one.
        if (Math.abs(view.cx - last.cx) > wider / 2 + 1e-6) bad.push(`${souls}: slides in x`);
        if (Math.abs(view.cy - last.cy) > wider / 2 / aspect + 1e-6) bad.push(`${souls}: slides in y`);
        last = view;
        if (souls < 2000) continue;
        const box = built(model, t);
        const height = view.width / aspect;
        // A town wider than the ground it was made on cannot be held by any sheet.
        const fits = view.width < widest - 1e-6;
        const out = Math.max(
          view.cx - view.width / 2 - box.x0,
          box.x1 - view.cx - view.width / 2,
          view.cy - height / 2 - box.y0,
          box.y1 - view.cy - height / 2,
        );
        if (fits && out > 1e-6) bad.push(`${souls}: built area ${out} m off the sheet`);
        // Below the 0.8 of a finished town: a sheet easing out to a ring a third wider shows that much country.
        const share = Math.max((box.x1 - box.x0) / view.width, (box.y1 - box.y0) / height);
        if (share < 0.6) bad.push(`${souls}: built area only ${share}`);
      }
      expect(bad.slice(0, 5), `aspect ${aspect}`).toEqual([]);
    }
  });
});

describe("the wall rings of a grown city", { timeout: 300_000 }, () => {
  const ringsAt = (model: TownModel) => townAt(model, MAX_BORN).walls.filter((w) => w.kind === "stone");

  it.each([1, 2, 3])("seed %i earns three stone rings at 50,000 souls and ordinary fortification", (seed) => {
    // Bug: the third ring needing a fortification of 0.7, so a default city shows two.
    const model = onFlat({ seed });
    expect(ringsAt(model).map((w) => w.ring)).toEqual([0, 1, 2]);
  });

  it("builds the third ring with the middle one from fortification 0.4, and none at all at 0", () => {
    // Bug: a threshold moved, or fortification 0 still walled.
    const some = (f: number) => townAt(onFlat({ seed: 2, fortification: f }), MAX_BORN).walls.map((w) => w.ring);
    expect(some(0.39)).toEqual([0]);
    expect(some(0.4)).toEqual([0, 1, 2]);
    expect(some(1)).toEqual([0, 1, 2]);
    expect(some(0)).toEqual([]);
  });

  it("puts lots between each ring and the next, so no ring runs round empty land", () => {
    // Bug: a ring beyond the built town. Counted by distance from the centre against each ring's mean radius.
    const model = onFlat({ seed: 3 });
    const [cx, cy] = model.centre;
    const radius = (points: Point[]) => points.reduce((s, [x, y]) => s + Math.hypot(x - cx, y - cy), 0) / points.length;
    const radii = [...model.walls].sort((a, b) => a.ring - b.ring).map((w) => radius(w.runs.flat()));
    expect(radii).toHaveLength(3);
    for (let k = 1; k < radii.length; k++) {
      const between = model.lots.filter((lot) => {
        const r = Math.hypot(lot.frontage[0][0] - cx, lot.frontage[0][1] - cy);
        return r > radii[k - 1] && r < radii[k];
      });
      expect(between.length, `ring ${k}`).toBeGreaterThan(20);
    }
  });
});

describe("every landmark stands wholly on the sheet", { timeout: 900_000 }, () => {
  // A wheel, a roof's overhang and a keep's enclosure are drawn a little outside the footprint.
  const DRAWN_MARGIN = 10;
  const SEEDS = [5, 1456, 7, 99, 21, 13, 42];
  const cases = SEEDS.flatMap((seed) => [90, 300, 600, 2800].map((souls) => [seed, souls] as const));
  it.each(cases)("seed %i at %i souls: the footprint and enclosure of each landmark stand inside the sheet", (seed, souls) => {
    // Bug: a sheet framed on the houses alone: at 90 souls the mill by the river, 150 to 210 m from the crossing,
    // stood half off a 420 m sheet (seed 5), and a keep 380 m out was cut off at 600 souls.
    const model = generateTown(recipe({ seed, population: souls }));
    const t = bornForPopulation(souls);
    const off: string[] = [];
    for (const aspect of [1, 1.5]) {
      const view = sheetFor(model, t, aspect);
      const half = view.width / 2 - DRAWN_MARGIN;
      const halfHeight = view.width / aspect / 2 - DRAWN_MARGIN;
      for (const mark of model.landmarks) {
        const stages = mark.stages.filter((stage) => stage.born <= t);
        const points = stages.flatMap((stage) => [...stage.parts.flatMap((part) => part.ring), ...(stage.enclosure?.ring ?? [])]);
        for (const [x, y] of points) {
          if (Math.abs(x - view.cx) > half || Math.abs(y - view.cy) > halfHeight) {
            off.push(`${mark.kind} at ${mark.at.map(Math.round).join(",")} (aspect ${aspect}) is off the sheet`);
            break;
          }
        }
      }
    }
    expect(off).toEqual([]);
  });
});

describe("a ward's name sits on the ward's own lots", { timeout: 600_000 }, () => {
  const seg = (pts: Point[]) => pts.slice(1).map((b, i): [Point, Point] => [pts[i], b]);
  const centroid = (ring: Point[]): Point => [
    ring.reduce((s, p) => s + p[0], 0) / ring.length,
    ring.reduce((s, p) => s + p[1], 0) / ring.length,
  ];
  // 60 m: about two blocks, so a name at the edge of its ward may overhang the last row of lots, never a district.
  const NEAR = 60;
  const craftsChecked: string[] = [];

  const cases = [1, 2, 3, 4, 5, 6].flatMap((seed) => [20000, 50000].map((souls) => [seed, souls] as const));
  it.each(cases)("seed %i at %i souls: every ward label and both ends of its span are on its lots' bank", (seed, souls) => {
    // Bug: a ward named at its seed, which can lie across the river from where its lots are (Guild Ward south
    // of the river, away from its ward).
    const model = generateTown(recipe({ seed, population: souls }));
    const river = model.water.filter((w) => w.kind === "river" && w.course).flatMap((r) => seg(r.course?.points ?? []));
    const walls = model.walls.flatMap((w) => w.runs.flatMap(seg));
    const crosses = (a: Point, b: Point) => [...river, ...walls].some(([p, q]) => segmentHit(a, b, p, q) !== null);
    const wardIds = new Set(model.wards.map((w) => w.id));
    let checked = 0;
    for (const label of model.labels.filter((l) => l.kind === "district" && wardIds.has(l.ref))) {
      const own = model.lots.filter((l) => l.ward === label.ref).map((l) => centroid(l.ring));
      if (own.length === 0 || !label.at) continue;
      const places: Point[] = [label.at, ...(label.span ?? [])];
      // The side most of the lots are on: the one the most of them can see each other from, past no river or wall.
      // A ward cut into two equal halves has two such sides, and its name may stand on either, but on one of them.
      const seen = own.map((c) => own.filter((o) => !crosses(c, o)).length);
      const most = Math.max(...seen);
      const sides = own.filter((_, i) => seen[i] === most);
      const msg = `${label.id} ${label.ref} at ${places.map((p) => p.join(",")).join(" ")}`;
      for (const p of places) {
        const gap = Math.min(...own.map((o) => Math.hypot(o[0] - p[0], o[1] - p[1])));
        expect(gap, `${msg} is far from every lot of its ward`).toBeLessThanOrEqual(NEAR);
      }
      expect(
        sides.some((c) => places.every((p) => !crosses(c, p))),
        `${msg} is across the river or a wall from most of its lots`,
      ).toBe(true);
      if (label.id.startsWith("district:crafts:")) craftsChecked.push(label.id);
      checked++;
    }
    expect(checked).toBeGreaterThan(3);
  });

  it("has put a crafts ward (the Guild Ward case) through the same check", () => {
    // Bug: the loop above skipping every crafts ward, which is the district that was named across the river.
    expect(craftsChecked.length).toBeGreaterThan(3);
  });
});

describe("a belt's name stands among the houses of the belt", { timeout: 600_000 }, () => {
  const centroid = (ring: Point[]): Point => [
    ring.reduce((s, p) => s + p[0], 0) / ring.length,
    ring.reduce((s, p) => s + p[1], 0) / ring.length,
  ];
  // About one block: the belt's own houses are the nearest ground to a name that stands on it.
  const NEAR = 45;
  const cases = [
    [42, 50000],
    [42, 20000],
    [7, 50000],
    [13, 50000],
    [5, 50000],
    [99, 50000],
    [21, 50000],
    [1456, 50000],
  ] as const;
  it.each(cases)("seed %i at %i souls: Inner City and Outer City and both ends of their span are by houses", (seed, souls) => {
    // Bug: the name set where the belt is widest as seen from the centre, which on a bank the town has hardly
    // reached is empty fields (seed 42 at 50,000 lettered OUTER CITY in the fields south of the river).
    const model = generateTown(recipe({ seed, population: souls }));
    const lots = model.lots.map((l) => centroid(l.ring));
    let checked = 0;
    for (const label of model.labels.filter((l) => l.id.startsWith("district:belt:"))) {
      if (!label.at) continue;
      for (const p of [label.at, ...(label.span ?? [])]) {
        const gap = Math.min(...lots.map((o) => Math.hypot(o[0] - p[0], o[1] - p[1])));
        expect(gap, `${label.id} at ${p.map(Math.round).join(",")} is ${Math.round(gap)} m from the nearest lot`).toBeLessThanOrEqual(NEAR);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe("the outer ring stands round what the town has built", { timeout: 900_000 }, () => {
  const seg = (pts: Point[]) => pts.slice(1).map((b, i): [Point, Point] => [pts[i], b]);
  const RAYS = 96;
  const CELL = 40;

  /** Metres to the nearest of the points, looking no farther than `limit`. */
  function nearestTo(points: readonly Point[]) {
    const cells = new Map<string, Point[]>();
    for (const p of points) {
      const key = `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`;
      const held = cells.get(key);
      if (held) held.push(p);
      else cells.set(key, [p]);
    }
    return (x: number, y: number, limit: number) => {
      let best = limit;
      const reach = Math.ceil(limit / CELL);
      for (let i = -reach; i <= reach; i++) {
        for (let j = -reach; j <= reach; j++) {
          for (const p of cells.get(`${Math.floor(x / CELL) + i},${Math.floor(y / CELL) + j}`) ?? []) {
            best = Math.min(best, Math.hypot(p[0] - x, p[1] - y));
          }
        }
      }
      return best;
    };
  }

  function measure(model: TownModel, ground: Ground) {
    const outer = model.walls.find((w) => w.ring === 2);
    if (!outer) throw new Error("no outer ring");
    const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
    const lots = model.lots.filter((l) => l.born <= outer.born && !farms.has(l.id));
    const toLot = nearestTo(lots.flatMap((l) => [...l.ring, ...l.frontage]));
    const [cx, cy] = model.centre;
    const edges = (ring: number) => model.walls.filter((w) => w.ring === ring).flatMap((w) => w.runs.flatMap(seg));
    const outerEdges = edges(2);
    const middleEdges = edges(1);
    /** How far along the ray the ring stands, or null where the ray meets none. */
    const along = (ring: [Point, Point][], x: number, y: number) => {
      const far: Point = [cx + x * 5000, cy + y * 5000];
      const hits = ring.map(([p, q]) => segmentHit([cx, cy], far, p, q)).filter((t): t is number => t !== null);
      return hits.length === 0 ? null : Math.max(...hits) * 5000;
    };
    const gaps: number[] = [];
    let samples = 0;
    let far = 0;
    let widest = 0;
    for (let i = 0; i < RAYS; i++) {
      const angle = (i / RAYS) * 2 * Math.PI;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const to = along(outerEdges, c, s);
      if (to === null) continue;
      gaps.push(toLot(cx + c * to, cy + s * to, 600));
      const from = along(middleEdges, c, s) ?? to;
      // Each sample stands for its ray's wedge at that distance, so near and far ground count by area.
      for (let d = from + 10; d < to - 10; d += 20) {
        const x = cx + c * d;
        const y = cy + s * d;
        const landmark = model.landmarks.some((m) => Math.hypot(x - m.at[0], y - m.at[1]) < m.radius);
        if (ground.waterGap(x, y) <= 0 || landmark) continue;
        const gap = toLot(x, y, 200);
        samples += d;
        if (gap > 40) far += d;
        const wall = Math.min(...[...outerEdges, ...middleEdges].map(([p, q]) => nearestOnSegment(p, q, x, y).distance));
        widest = Math.max(widest, Math.min(gap, wall, ground.waterGap(x, y)));
      }
    }
    gaps.sort((a, b) => a - b);
    return {
      born: outer.born,
      median: gaps[Math.floor(gaps.length / 2)],
      ninety: gaps[Math.floor(gaps.length * 0.9)],
      widest,
      open: far / samples,
    };
  }

  /** The share of the town's non-farm home-bank lots, born by the outer ring, that the straight way from the centre crosses it to reach. */
  function outsideShare(model: TownModel): number {
    const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
    const river = model.water.filter((w) => w.kind === "river" && w.course).flatMap((r) => seg(r.course?.points ?? []));
    const walls = model.walls.filter((w) => w.ring === 2);
    const born = Math.min(...walls.map((w) => w.born));
    const edges = walls.flatMap((w) => w.runs.flatMap(seg));
    // The wall is on the town's own bank only, and a run broken by the river is no wall.
    const lots = model.lots
      .filter((l) => l.born <= born && !farms.has(l.id))
      .map((l) => l.frontage[0])
      .filter((p) => !river.some(([a, b]) => segmentHit(model.centre, p, a, b) !== null));
    return lots.filter((p) => edges.some(([a, b]) => segmentHit(model.centre, p, a, b) !== null)).length / lots.length;
  }

  const cases = ["real", "flat"].flatMap((kind) => [7, 11, 21, 31].map((seed) => [kind, seed] as const));
  it.each(cases)("%s ground, seed %i: it hugs the houses and holds no large empty ground", (kind, seed) => {
    // Bug: a ring at a radius rather than round the built ground, enclosing a field at 50,000 souls, or one
    // dated by the slider alone and raised before or long after the ground inside it is full.
    const of = recipe({ seed });
    const ground = kind === "real" ? makeGround(of) : testGround();
    const model = townOnGround(of, ground);
    expect(model.walls.map((w) => w.ring)).toEqual([0, 1, 2]);
    const found = measure(model, ground);
    expect(found.median, "median gap to the wall").toBeLessThanOrEqual(70);
    expect(found.ninety, "90th centile gap").toBeLessThanOrEqual(150);
    expect(found.widest, "widest empty disc").toBeLessThanOrEqual(110);
    expect(found.open, "share farther than 40 m from a lot").toBeLessThanOrEqual(0.15);
    // Ground that cannot hold the town the slider aims at raises the ring when it is 85% full.
    const full = bornForPopulation(0.85 * model.dwellingBorn.length * SOULS_PER_DWELLING);
    const tuned = Math.min(tune(of).wallBorn[2] ?? Number.NaN, full);
    expect(Math.abs(found.born - tuned), `born ${found.born} against ${tuned}`).toBeLessThanOrEqual(0.05);
  });

  // The sweep over how much the DM fortifies: 0.4 is where the third ring starts, 1 the earliest walls.
  const sweep = [1456, 7, 99, 21, 13, 5].flatMap((seed) => [0.4, 0.7, 1].map((fortification) => ({ seed, fortification })));
  it.each(sweep)("seed $seed, fortification $fortification: the ring is built round the lots and hugs them", (c) => {
    // Bug: the wall following the built ground only at the default fortification: a ring raised early (1) or
    // with the third ring just earned (0.4) at a fixed radius, with lots outside it or fields inside it.
    const of = recipe({ seed: c.seed, fortification: c.fortification });
    const ground = makeGround(of);
    const model = townOnGround(of, ground);
    expect(model.walls.map((w) => w.ring)).toEqual([0, 1, 2]);
    const row = measure(model, ground);
    // Limits just over the worst of the 18 (measured 18 Dec 2026: 3.4%, 59 m, 187 m, 102 m, 7.4%): the outer
    // ring's suburbs stand outside it by design, so a few lots in a hundred are, and a ring raised at 0.4 has
    // more empty ground inside it than at the default.
    expect(outsideShare(model), "share of lots outside the ring").toBeLessThan(0.04);
    expect(row.median, "median gap to the wall").toBeLessThanOrEqual(65);
    expect(row.ninety, "90th centile gap").toBeLessThanOrEqual(200);
    expect(row.widest, "widest empty disc").toBeLessThanOrEqual(110);
    expect(row.open, "share farther than 40 m from a lot").toBeLessThanOrEqual(0.09);
  });
});

describe("woods round a grown city", { timeout: 300_000 }, () => {
  const wooded = { ...testGround(), cover: () => 1 };

  /** The wood trees inside the sheet a 50,000 city is framed on. */
  function woodsInFrame(model: TownModel): Point[] {
    const view = sheetFor(model, MAX_BORN, 1);
    const half = view.width / 2;
    const { trees } = model.outskirts;
    const wood = TREE_KINDS.indexOf("wood");
    const found: Point[] = [];
    for (let i = 0; i < trees.length; i += 6) {
      if (trees[i + 5] !== wood) continue;
      if (Math.abs(trees[i] - view.cx) <= half && Math.abs(trees[i + 1] - view.cy) <= half) found.push([trees[i], trees[i + 1]]);
    }
    return found;
  }

  it("starts the woods where the canvas does, about raw 1.2, so the tight frame shows them", () => {
    // Bug: woods planted only from raw 1.3 while the city is framed tight: with no wall, the framed sheet of this
    // seed holds about 18,000 wood trees at 1.3 and about 31,000 from 1.2 (measured); 25,000 sits between.
    const model = townOnGround(recipe({ seed: 2, fortification: 0 }), wooded);
    expect(woodsInFrame(model).length).toBeGreaterThan(25_000);
  });

  it("plants no wood inside the outermost wall ring", () => {
    // Bug: woods from 1.2 reaching in past a ring that stands at about 1.3, so trees grow inside the town.
    const model = townOnGround(recipe({ seed: 2 }), wooded);
    const found = woodsInFrame(model);
    expect(found.length).toBeGreaterThan(100);
    // Flat ground has no river, so the outer ring is one closed run.
    const outer = model.walls.filter((w) => w.ring === 2).flatMap((w) => w.runs);
    expect(outer).toHaveLength(1);
    expect(found.filter((p) => pointInRing(outer[0], p[0], p[1]))).toHaveLength(0);
  });
});

describe("the sheet and the DM's paint", { timeout: 300_000 }, () => {
  const stroke = (id: string, kind: TownStrokeKind, radius: number, model: TownModel, ...offsets: Point[]): Stroke<TownStrokeKind> => ({
    id,
    kind,
    radius,
    paths: [offsets.map(([dx, dy]) => [model.centre[0] + dx, model.centre[1] + dy] as Point)],
  });
  /** Whether the points all lie on the sheet. */
  const holds = (view: { cx: number; cy: number; width: number }, aspect: number, points: Point[]) =>
    points.every(
      ([x, y]) =>
        Math.abs(x - view.cx) <= view.width / 2 && Math.abs(y - view.cy) <= view.width / 2 / aspect,
    );

  it.each([
    [1, 400],
    [5, 600],
    [7, 900],
  ])("seed %i at %i souls keeps a lake, a forest and a cliff painted a few hundred metres out on the sheet", (seed, souls) => {
    // Bug: the sheet frames only houses, walls and landmarks, so paint beside a re-sited village is cut off at
    // the sheet's edge, and the DM's work is out of view.
    const model = onFlat({ seed, population: souls });
    const t = bornForPopulation(souls);
    const marks = [
      stroke("l", "water", 30, model, [330, 20], [345, 40]),
      stroke("f", "forest", 40, model, [-320, -40], [-300, 60]),
      stroke("c", "cliff", 25, model, [20, 340], [-60, 345]),
    ];
    const points = marks.flatMap((m) => m.paths.flat());
    for (const aspect of [1, 1.5]) {
      const bare = sheetFor(model, t, aspect);
      const view = sheetFor(model, t, aspect, marks);
      expect(holds(bare, aspect, points), "the bare sheet already holds it: the case proves nothing").toBe(false);
      expect(holds(view, aspect, points)).toBe(true);
    }
  });

  it.each([
    [1, 400],
    [5, 600],
    [7, 900],
  ])("seed %i at %i souls keeps a pin and a lock ring a few hundred metres out on the sheet", (seed, souls) => {
    // Bug: sheetFor framed strokes only, so after a Reroll a pin beside the re-sited town fell off the sheet and
    // was clamped to its edge on Keep, and a lock's ring ran off it.
    const model = onFlat({ seed, population: souls });
    const t = bornForPopulation(souls);
    const [cx, cy] = model.centre;
    const pins = [{ id: "p", kind: "place" as const, x: cx + 320, y: cy + 30 }];
    const ring: Point[] = [[cx - 340, cy - 60], [cx - 300, cy - 60], [cx - 300, cy - 20], [cx - 340, cy - 20]];
    const points: Point[] = [[pins[0].x, pins[0].y], ...ring];
    for (const aspect of [1, 1.5]) {
      const bare = sheetFor(model, t, aspect);
      const view = sheetFor(model, t, aspect, [], { pins, rings: [ring] });
      expect(holds(bare, aspect, points), "the bare sheet already holds it: the case proves nothing").toBe(false);
      expect(holds(view, aspect, points)).toBe(true);
    }
  });

  it("does not let a pin far in the country widen the sheet, and only widens a few percent a stop", () => {
    // Bug: framing every pin whole, so one pin a kilometre out turns a village into a speck; or a pin that joins
    // the frame at one stop lurching the sheet.
    const model = onFlat({ seed: 5 });
    const [cx, cy] = model.centre;
    const far = [{ id: "f", kind: "place" as const, x: cx + 1400, y: cy }];
    for (const souls of [400, 3000]) {
      const t = bornForPopulation(souls);
      expect(sheetFor(model, t, 1.5, [], { pins: far })).toEqual(sheetFor(model, t, 1.5));
    }
    const near = [{ id: "n", kind: "place" as const, x: cx + 330, y: cy }];
    let last = sheetFor(model, bornForPopulation(SLIDER_SOULS[0]), 1.5, [], { pins: near });
    for (const souls of SLIDER_SOULS) {
      const view = sheetFor(model, bornForPopulation(souls), 1.5, [], { pins: near });
      expect(view.width, `${souls}`).toBeGreaterThanOrEqual(last.width - 1e-6);
      expect(view.width, `${souls}`).toBeLessThanOrEqual(last.width * 1.04 + 1e-6);
      last = view;
    }
  });

  it("does not let a stroke far in the country widen the sheet", () => {
    // Bug: framing every stroke whole, so one forest a kilometre out turns a village into a speck on a huge sheet.
    // Paint beyond PAINT_REACH of the built ground moves nothing, and a long river is framed only by the part near.
    for (const [seed, souls] of [[1, 400], [5, 600], [7, 900]] as const) {
      const model = onFlat({ seed, population: souls });
      const t = bornForPopulation(souls);
      const far = stroke("f", "forest", 80, model, [900, 0], [950, 40]);
      expect(sheetFor(model, t, 1.5, [far])).toEqual(sheetFor(model, t, 1.5));
      const river = stroke("r", "river", 20, model, [-900, 10], [900, 10]);
      const view = sheetFor(model, t, 1.5, [river]);
      expect(view.width).toBeLessThan(sheetFor(model, t, 1.5).width + 2 * PAINT_REACH + 2 * 60 + 400);
      expect(view.width).toBeLessThan(1500);
    }
  });

  it("is unchanged when there is no paint, however it is asked for", () => {
    // Bug: the paint step leaving a trace (a box of nothing, a widened margin) on towns that have no strokes.
    for (const [seed, souls] of [[1, 150], [2, 700], [3, 2200], [4, 12000]] as const) {
      const model = onFlat({ seed, population: souls });
      const t = bornForPopulation(souls);
      expect(sheetFor(model, t, 1, [])).toEqual(sheetFor(model, t, 1));
    }
  });

  it("still only widens, a few percent a stop, with paint on it", () => {
    // Bug: paint that joins the frame at one stop lurching the sheet by hundreds of metres in one drag step.
    const model = onFlat({ seed: 5 });
    const marks = [stroke("f", "forest", 40, model, [330, 20], [345, 80]), stroke("c", "cliff", 25, model, [-340, -50], [-330, 70])];
    for (const aspect of [1, 1.5]) {
      let last = sheetFor(model, bornForPopulation(SLIDER_SOULS[0]), aspect, marks);
      for (const souls of SLIDER_SOULS) {
        const view = sheetFor(model, bornForPopulation(souls), aspect, marks);
        expect(view.width, `${souls}`).toBeGreaterThanOrEqual(last.width - 1e-6);
        expect(view.width, `${souls}`).toBeLessThanOrEqual(last.width * 1.04 + 1e-6);
        last = view;
      }
    }
  });
});
