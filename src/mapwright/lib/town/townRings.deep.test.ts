/*
 * The big-town promises that only the whole pipeline can keep (#1456): a grown city earns its wall rings and they
 * stand round what is built, and a district's name stays on its own ground.
 */

import { describe, expect, it, vi } from "vitest";
import { townOnGround } from "@/mapwright/lib/town/generate";
import { townOnFor } from "@/mapwright/lib/town/townMemo";
import { pointInRing, segmentHit } from "@/mapwright/lib/town/geom";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { makeGround } from "@/mapwright/lib/town/ground";
import type { Ground } from "@/mapwright/lib/town/stageTypes";
import { bornForPopulation, MAX_BORN, SOULS_PER_DWELLING, tune } from "@/mapwright/lib/town/params";
import { testGround } from "@/mapwright/lib/town/testGround";
import { sheetFor, townAt } from "@/mapwright/lib/town/view";
import { TREE_KINDS, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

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

const onFlat = (over: Partial<TownRecipe> = {}) => townOnFor(recipe(over), flat);

describe("the wall rings of a grown city", { timeout: 60_000 }, () => {
  const ringsAt = (model: TownModel) => townAt(model, MAX_BORN).walls.filter((w) => w.kind === "stone");

  it.each([2])("seed %i earns three stone rings at 50,000 souls and ordinary fortification", (seed) => {
    // Bug: the third ring needing a fortification of 0.7, so a default city shows two.
    const model = onFlat({ seed });
    expect(ringsAt(model).map((w) => w.ring)).toEqual([0, 1, 2]);
  });

  it("puts lots between each ring and the next, so no ring runs round empty land", () => {
    // Bug: a ring beyond the built town. Counted by distance from the centre against each ring's mean radius.
    const model = onFlat({ seed: 2 });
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

describe("the outer ring stands round what the town has built", { timeout: 60_000 }, () => {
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

  const cases = [["real", 7], ["flat", 21]] as const;
  it.each(cases)("%s ground, seed %i: it hugs the houses and holds no large empty ground", (kind, seed) => {
    // Bug: a ring at a radius rather than round the built ground, enclosing a field at 50,000 souls, or one
    // dated by the slider alone and raised before or long after the ground inside it is full.
    const of = recipe({ seed });
    const ground = kind === "real" ? makeGround(of) : testGround();
    const model = townOnFor(of, ground);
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
  const sweep = [{ seed: 1456, fortification: 0.4 }, { seed: 7, fortification: 1 }];
  it.each(sweep)("seed $seed, fortification $fortification: the ring is built round the lots and hugs them", (c) => {
    // Bug: the wall following the built ground only at the default fortification: a ring raised early (1) or
    // with the third ring just earned (0.4) at a fixed radius, with lots outside it or fields inside it.
    const of = recipe({ seed: c.seed, fortification: c.fortification });
    const ground = makeGround(of);
    const model = townOnGround(of, ground);
    expect(model.walls.map((w) => w.ring)).toEqual([0, 1, 2]);
    const row = measure(model, ground);
    // Limits just over the worst of seeds 1456, 7, 99, 21, 13 and 5 at 0.4, 0.7 and 1 (measured 18 Dec 2026: 3.4%, 59 m, 187 m, 102 m, 7.4%): the outer
    // ring's suburbs stand outside it by design, so a few lots in a hundred are, and a ring raised at 0.4 has
    // more empty ground inside it than at the default.
    expect(outsideShare(model), "share of lots outside the ring").toBeLessThan(0.04);
    expect(row.median, "median gap to the wall").toBeLessThanOrEqual(65);
    expect(row.ninety, "90th centile gap").toBeLessThanOrEqual(200);
    expect(row.widest, "widest empty disc").toBeLessThanOrEqual(110);
    expect(row.open, "share farther than 40 m from a lot").toBeLessThanOrEqual(0.09);
  });
});

describe("woods round a grown city", { timeout: 60_000 }, () => {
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
