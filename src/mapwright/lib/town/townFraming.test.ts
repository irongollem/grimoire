/*
 * The big-town promises that only the whole pipeline can keep (#1456): the sheet is filled by the built and
 * walled area, a grown city earns its wall rings, and a district's name stays on its own ground.
 */
import { describe, expect, it } from "vitest";
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { pointInRing, segmentHit } from "@/mapwright/lib/town/geom";
import { bornForPopulation, MAX_BORN } from "@/mapwright/lib/town/params";
import { testGround } from "@/mapwright/lib/town/testGround";
import { sheetFor, townAt } from "@/mapwright/lib/town/view";
import { TREE_KINDS, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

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

const flat = testGround();
const onFlat = (over: Partial<TownRecipe> = {}) => townOnGround(recipe(over), flat);

/** The non-farm lots born by `t` and the outermost wall standing, as one box. */
function built(model: TownModel, t: number) {
  const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
  const walls = model.walls.filter((w) => w.born <= t);
  const outer = Math.max(...walls.map((w) => w.ring), -1);
  const points: Point[] = [
    ...model.lots.filter((l) => l.born <= t && !farms.has(l.id)).flatMap((l) => l.frontage),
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

  it("frames a village as before, whatever the walls and the outskirts", () => {
    // Bug: the tight frame reaching below 1,000 souls: a village at 600 souls is 2.4 * reach + 160 wide.
    const model = onFlat({ seed: 1, population: 600 });
    const t = bornForPopulation(600);
    const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
    let reach = 0;
    for (const lot of model.lots) {
      if (lot.born > t || farms.has(lot.id)) continue;
      for (const [x, y] of lot.frontage) reach = Math.max(reach, Math.hypot(x - model.centre[0], y - model.centre[1]));
    }
    expect(sheetFor(model, t, 1.5).width).toBeCloseTo(Math.max(420, 2.4 * reach + 160), 6);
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
      const majority = own.reduce((best, c) => {
        const seen = own.filter((o) => !crosses(c, o)).length;
        return seen > best.seen ? { c, seen } : best;
      }, { c: own[0], seen: -1 }).c;
      for (const p of places) {
        const msg = `${label.id} ${label.ref} at ${p.join(",")}`;
        const gap = Math.min(...own.map((o) => Math.hypot(o[0] - p[0], o[1] - p[1])));
        expect(gap, `${msg} is far from every lot of its ward`).toBeLessThanOrEqual(NEAR);
        expect(crosses(majority, p), `${msg} is across the river or a wall from most of its lots`).toBe(false);
      }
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

describe("a wall ring stands round what the town has grown into", { timeout: 900_000 }, () => {
  const seg = (pts: Point[]) => pts.slice(1).map((b, i): [Point, Point] => [pts[i], b]);
  /** Per ring that stands: the share of the town's non-farm home-bank lots, born by the ring, outside it, and the clearance. */
  function measure(model: TownModel) {
    const farms = new Set(model.buildings.filter((b) => b.use === "farm").map((b) => b.lot));
    const river = model.water.filter((w) => w.kind === "river" && w.course).flatMap((r) => seg(r.course?.points ?? []));
    const out: { ring: number; outside: number; clearance: number | null }[] = [];
    // The outer ring only: the inner two are the old and middle town's walls, which the town outgrows on purpose.
    for (const ring of [2]) {
      const walls = model.walls.filter((w) => w.ring === ring);
      if (walls.length === 0) continue;
      const born = Math.min(...walls.map((w) => w.born));
      const edges = walls.flatMap((w) => w.runs.flatMap(seg));
      const lots = model.lots
        .filter((l) => l.born <= born && !farms.has(l.id))
        .map((l) => l.frontage[0])
        // The wall is on the town's own bank only.
        .filter((p) => !river.some(([a, b]) => segmentHit(model.centre, p, a, b) !== null));
      let outside = 0;
      for (const p of lots) {
        // Outside when the straight way from the centre meets the wall (a run broken by the river is no wall).
        if (edges.some(([a, b]) => segmentHit(model.centre, p, a, b) !== null)) outside++;
      }
      // The gap at the town's far edge: along the ray from the centre through the outermost lot, how far from
      // that lot to the wall (negative when the lot is past it).
      const centre = model.centre;
      const far = lots.reduce((best, p) => (Math.hypot(p[0] - centre[0], p[1] - centre[1]) > Math.hypot(best[0] - centre[0], best[1] - centre[1]) ? p : best), lots[0]);
      const reach = Math.hypot(far[0] - centre[0], far[1] - centre[1]);
      const ahead: Point = [centre[0] + 3 * (far[0] - centre[0]), centre[1] + 3 * (far[1] - centre[1])];
      const hits = edges.map(([a, b]) => segmentHit(centre, ahead, a, b)).filter((t): t is number => t !== null);
      const clearance = hits.length === 0 ? null : (Math.min(...hits) * 3 - 1) * reach;
      out.push({ ring, outside: outside / lots.length, clearance });
    }
    return out;
  }

  const cases = [1, 2, 3, 4, 5, 6].flatMap((seed) => [0.4, 0.7, 1].map((fortification) => ({ seed, fortification })));
  const all: { ring: number; outside: number; clearance: number | null }[] = [];
  it.each(cases)("seed $seed, fortification $fortification: under 2% of the lots a ring was built round lie outside it", (c) => {
    // Bug: an outer ring at a fixed 1.3 (1,500 m) whatever the town had grown to when it went up.
    const model = generateTown(recipe({ seed: c.seed, population: 50000, fortification: c.fortification }));
    const rows = measure(model);
    for (const row of rows) {
      expect(row.outside, `ring ${row.ring}`).toBeLessThan(0.02);
      all.push(row);
    }
  });

  it("leaves the outermost lot a median of 40 to 250 m inside its ring, and three in four under 250", () => {
    // Bug: a ring so far out the town never fills it (clearance in the hundreds of metres).
    const gaps = all.flatMap((r) => (r.clearance === null ? [] : [r.clearance])).sort((a, b) => a - b);
    expect(gaps.length).toBeGreaterThan(12);
    const median = gaps[Math.floor(gaps.length / 2)];
    expect(median).toBeGreaterThanOrEqual(40);
    expect(median).toBeLessThanOrEqual(250);
    // A city that walls early (fortification 1) is where a fixed edge stands furthest out: 370 m and more.
    expect(gaps[Math.floor(gaps.length * 0.75)]).toBeLessThanOrEqual(250);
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
