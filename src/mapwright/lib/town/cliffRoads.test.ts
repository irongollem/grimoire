/*
 * Roads and plots meet a brushed cliff (#1456). A road crosses a face only by a stair, so only a great road may,
 * and then roughly square to the crest; a side street stops at the face. Nothing is laid out on the face.
 *
 * Counted at the three moments the maintainer looks at (600, 2,800 and 20,000 souls) on a 1 km cliff through the
 * built ground: before this, seeds 7, 21, 13, 99 and 1456 had 12, 7, 12, 5 and 4 crossings at 20 to 89 degrees,
 * most of them side streets; now the worst is 2 crossings (seed 99), both great roads, at 85 and 88 degrees.
 */
import { describe, expect, it, vi } from "vitest";
import { cliffEdges } from "@/mapwright/lib/strokes";
import { generateTown } from "@/mapwright/lib/town/generate";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { NEVER, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

vi.setConfig({ testTimeout: 120_000 });

const recipe = (seed: number, strokes: Stroke<TownStrokeKind>[] = [], locks: TownRecipe["locks"] = []): TownRecipe => ({
  seed,
  strokes,
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks,
});

const plain = new Map<number, TownModel>();
const flatTown = (seed: number): TownModel => {
  const held = plain.get(seed) ?? generateTown(recipe(seed));
  plain.set(seed, held);
  return held;
};

/** A straight 1 km cliff, east to west, `south` metres below the town's middle; its low side is south. */
function cliffAt(seed: number, south: number): Stroke<TownStrokeKind> {
  const [cx, cy] = flatTown(seed).centre;
  return { id: "cliff", kind: "cliff", radius: 40, paths: [[[cx - 500, cy + south], [cx + 500, cy + south]]] };
}

const painted = new Map<string, TownModel>();
function withCliff(seed: number, south: number): TownModel {
  const key = `${seed}/${south}`;
  const held = painted.get(key) ?? generateTown(recipe(seed, [cliffAt(seed, south)]));
  painted.set(key, held);
  return held;
}

interface Crossing {
  kind: string;
  /** Degrees between the road and the crest: 90 is square. */
  angle: number;
}

/** Where the roads standing at `souls` cross the crest, one entry a crossing. */
function crossings(model: TownModel, mark: Stroke<TownStrokeKind>, souls: number): Crossing[] {
  const born = bornForPopulation(souls);
  const crest = cliffEdges([mark])[0].points;
  const out: Crossing[] = [];
  for (const road of model.roads) {
    if (road.kind === "bridge") continue;
    for (let i = 0; i + 1 < road.points.length; i++) {
      if (road.since[0][i] > born || road.since[0][i + 1] > born) continue;
      const [a, b] = [road.points[i], road.points[i + 1]];
      for (let j = 0; j + 1 < crest.length; j++) {
        const [c, d] = [crest[j], crest[j + 1]];
        const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
        const k = rx * sy - ry * sx;
        if (k === 0) continue;
        const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / k;
        const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / k;
        if (!(t >= 0 && t < 1 && u >= 0 && u < 1)) continue;
        const cos = Math.abs(rx * sx + ry * sy) / Math.hypot(rx, ry) / Math.hypot(sx, sy);
        out.push({ kind: road.kind, angle: (Math.acos(Math.min(1, cos)) * 180) / Math.PI });
      }
    }
  }
  return out;
}

/** Worst seen on these seeds is 2 crossings (seed 99); a street crossing is a failure outright. */
const MOST_CROSSINGS = 3;
/** The squarest worst seen is 84 degrees; without the cost, great roads crossed at 25 to 75. */
const LEAST_ANGLE = 70;

describe("a street meets a cliff", () => {
  it.each([7, 21, 13, 99, 1456])(
    "crosses a 1 km cliff only by a few great roads, roughly square to it (seed %i)",
    (seed) => {
      // Bug: side streets and spurs growing straight over the face (12 crossings on seed 13, most at a slant), and
      // a great road smoothed to slant across it.
      const mark = cliffAt(seed, 150);
      const model = withCliff(seed, 150);
      for (const souls of [600, 2800, 20000]) {
        const found = crossings(model, mark, souls);
        expect(found.length, `${seed} at ${souls}`).toBeLessThanOrEqual(MOST_CROSSINGS);
        expect(found.filter((c) => c.kind !== "arterial"), `${seed} at ${souls}`).toEqual([]);
        for (const { angle } of found) expect(angle).toBeGreaterThanOrEqual(LEAST_ANGLE);
      }
    },
  );

  it("does not change a town the cliff is nowhere near", () => {
    // Bug: the cost or the guards acting with no face on the ground; the model hash stays as pinned.
    const [cx, cy] = flatTown(7).centre;
    const far: Stroke<TownStrokeKind> = { id: "cliff", kind: "cliff", radius: 25, paths: [[[cx + 900, cy + 900], [cx + 960, cy + 900]]] };
    const model = generateTown(recipe(7, [far]));
    expect(model.roads).toEqual(flatTown(7).roads);
  });
});

/** Strictly on the face of a straight cliff made by cliffAt: the 16 m below the crest, clear of both tapered ends. */
function onFace([x, y]: Point, mark: Stroke<TownStrokeKind>): boolean {
  const [[ax, ay], [bx]] = mark.paths[0];
  return y > ay && y < ay + 16 && x > ax + 70 && x < bx - 70;
}

describe("nothing is laid on a face", () => {
  it.each([7, 21])("no garden plot and no field strip lies on a cliff's face (seed %i)", (seed) => {
    // Bug: a croft or a field whose middle and corners clear the face while the face runs between them.
    const mark = cliffAt(seed, 150);
    const model = withCliff(seed, 150);
    const gardens = model.lots.flatMap((lot) => (lot.garden ? [lot.garden.ring] : []));
    expect(gardens.length).toBeGreaterThan(0);
    const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const dense = (ring: Point[]) => ring.flatMap((p, i) => [p, mid(p, ring[(i + 1) % ring.length])]);
    expect(gardens.flatMap(dense).filter((p) => onFace(p, mark))).toEqual([]);
    const strips = model.outskirts.fields.flatMap((f) => f.strips.flatMap((strip) => strip));
    expect(strips.filter((p) => onFace(p, mark))).toEqual([]);
  });
});

describe("a lock under a cliff", () => {
  it("keeps a locked street exactly as locked where the cliff is painted across it", () => {
    // Bug: the face guards rerouting, cutting or dropping a street the DM locked.
    const seed = 7;
    const base = flatTown(seed);
    const block = base.blocks
      .filter((b) => b.gone >= NEVER)
      .find((b) => b.ring.length > 2);
    expect(block).toBeDefined();
    const lock = lockBlock(base, (block as NonNullable<typeof block>).id);
    const roadPoints = lock.roads.flatMap((r) => r.points);
    expect(roadPoints.length).toBeGreaterThan(0);
    const y = roadPoints.reduce((sum, p) => sum + p[1], 0) / roadPoints.length;
    const x = roadPoints.reduce((sum, p) => sum + p[0], 0) / roadPoints.length;
    const mark: Stroke<TownStrokeKind> = { id: "cliff", kind: "cliff", radius: 40, paths: [[[x - 500, y], [x + 500, y]]] };
    const model = generateTown(recipe(seed, [mark], [lock]));
    const key = (a: Point, b: Point) => [a.join(), b.join()].sort().join(" ");
    const present = new Set(model.roads.flatMap((r) => r.points.slice(1).map((p, i) => key(r.points[i], p))));
    for (const road of lock.roads) {
      for (let i = 0; i + 1 < road.points.length; i++) expect(present.has(key(road.points[i], road.points[i + 1]))).toBe(true);
    }
    // The cliff does cross what was locked, or this proves nothing.
    expect(crossings({ ...model, roads: model.roads.filter((r) => r.id.includes("@lock")) }, mark, 20000).length).toBeGreaterThan(0);
  });
});
