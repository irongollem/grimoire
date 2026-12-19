/*
 * Growth is identity (#1456): the model shown at a population is exactly the full model cut at that moment, and a
 * later moment never changes what an earlier one showed. Each part of the model has a date, so a bug that drops or
 * edits one only at a large population (a ward past 20,000 souls, a lot born late) is invisible on a small town:
 * these towns grow to 50,000 and every part is compared at every band, against a cut written here from the
 * model's own dates and not from view.ts. Roads, blocks, greens and names are also held back until something
 * needs them (served.ts): of those the cut by date is the most that may show, the great roads show all of it,
 * and a street a house fronts onto may never be held back.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { testGround } from "@/mapwright/lib/town/testGround";
import { townAt } from "@/mapwright/lib/town/view";
import type { Road, TownModel, TownRecipe } from "@/mapwright/public/town";
import type { Dated } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

/** Across the four bands, hamlet to a city past 20,000. */
const POPULATIONS = [40, 90, 150, 400, 1000, 2600, 5000, 9000, 14000, 20000, 20500, 30000, 40000, 50000];

type Pin = TownRecipe["pins"][number];
const recipe = (over: Partial<TownRecipe>): TownRecipe => ({
  seed: 7,
  strokes: [],
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.8,
  greenery: 0.5,
  locks: [],
  ...over,
});

/** A mill and a docks pinned on the bank of the flat test river, which runs along y = 60. */
const riverPins: Pin[] = [
  { id: "mill", kind: "mill", x: -300, y: 75 },
  { id: "docks", kind: "docks", x: 120, y: 75 },
];
/** The flat test ground, with a height grid as fine as real ground's, which the reach grid takes its step from. */
function flatRiver() {
  const ground = testGround({ river: { y: 60, halfWidth: 12 } });
  const cols = 313;
  return { ...ground, heightGrid: { x0: -2496, y0: -2496, step: 16, cols, rows: cols, values: Array<number>(cols * cols).fill(5) } };
}
const site = { rivers: [{ enter: [-1500, 40] as [number, number], leave: [1500, 90] as [number, number], width: 24 }] };

const SEEDS: { name: string; make: () => TownModel }[] = [
  { name: "seed 7, flat ground with a river, mill and docks", make: () => townOnGround(recipe({ seed: 7, pins: riverPins }), flatRiver()) },
  { name: "seed 11, flat ground, tight sprawl", make: () => townOnGround(recipe({ seed: 11, sprawl: 0.2, pins: riverPins }), flatRiver()) },
  { name: "seed 21, real ground with a river", make: () => generateTown(recipe({ seed: 21, site })) },
  { name: "seed 31, real ground, wide sprawl", make: () => generateTown(recipe({ seed: 31, sprawl: 0.8, site })) },
];

// ---- The cut, written from the dates alone ----

const alive = (e: Dated & { gone: number }, t: number) => e.born <= t && t < e.gone;

function pieces(road: Road, t: number): Road[] {
  const out: Road[] = [];
  let start = -1;
  const close = (end: number) => {
    if (start >= 0 && end - start >= 2) {
      const n = out.length;
      out.push({
        ...road,
        id: n === 0 ? road.id : `${road.id}:${n}`,
        points: road.points.slice(start, end),
        since: road.since.map((s) => s.slice(start, end)) as Road["since"],
      });
    }
    start = -1;
  };
  road.points.forEach((_, i) => {
    if (road.since[0][i] <= t) {
      if (start < 0) start = i;
    } else close(i);
  });
  close(road.points.length);
  return out;
}

const lastBorn = <T extends Dated>(list: readonly T[], t: number): T[] => {
  const seen = list.filter((e) => e.born <= t);
  return seen.length ? [seen[seen.length - 1]] : [];
};

function cut(m: TownModel, t: number): TownModel {
  const wards = m.wards.filter((w) => w.born <= t);
  const known = new Set(wards.map((w) => w.id));
  const wardOf = (ward: string | null) => (ward !== null && known.has(ward) ? ward : null);
  const trees: number[] = [];
  for (let i = 0; i < m.outskirts.trees.length; i += 6) {
    const [born, gone] = [m.outskirts.trees[i + 3], m.outskirts.trees[i + 4]];
    if (born <= t && t < gone) trees.push(...m.outskirts.trees.slice(i, i + 6));
  }
  return {
    ...m,
    dwellingBorn: m.dwellingBorn.filter((b) => b <= t),
    roads: m.roads.flatMap((r) => pieces(r, t)),
    bridges: m.bridges.map((b) => ({ ...b, stages: lastBorn(b.stages, t) })).filter((b) => b.stages.length),
    blocks: m.blocks.filter((b) => alive(b, t)).map((b) => ({ ...b, ward: wardOf(b.ward) })),
    lots: m.lots
      .filter((l) => l.born <= t)
      .map((l) => ({ ...l, ward: wardOf(l.ward), garden: l.garden && l.garden.born <= t ? l.garden : null })),
    buildings: m.buildings.filter((b) => b.born <= t).map((b) => ({ ...b, parts: b.parts.filter((p) => p.born <= t) })),
    landmarks: m.landmarks.map((l) => ({ ...l, stages: lastBorn(l.stages, t) })).filter((l) => l.stages.length),
    squares: m.squares.map((s) => ({ ...s, stages: lastBorn(s.stages, t) })).filter((s) => s.stages.length),
    walls: m.walls.filter((w) => w.born <= t),
    wards,
    outskirts: {
      ...m.outskirts,
      fields: m.outskirts.fields.filter((f) => alive(f, t)),
      hedges: m.outskirts.hedges.filter((h) => alive(h, t)),
      trees,
    },
    labels: m.labels.map((l) => ({ ...l, texts: lastBorn(l.texts, t) })).filter((l) => l.texts.length),
  };
}

/** The parts a moment may hold back for want of a house, checked one by one instead of as a whole. */
const HELD_BACK = new Set<keyof TownModel>(["roads", "blocks", "squares", "labels"]);

const through = (r: Road) => r.kind === "arterial" || r.kind === "bridge";
const edgesOf = (roads: readonly Road[]) =>
  roads.flatMap((r) =>
    r.points
      .slice(1)
      .map((p, i) => `${r.id.split(":")[0]} ${r.points[i]} ${p} ${r.since.map((s) => `${s[i]},${s[i + 1]}`)}`),
  );

/** What of the moment breaks the bounds the dates set on what may be held back. */
function beyond(m: TownModel, shown: TownModel, wanted: TownModel, t: number): string[] {
  const out: string[] = [];
  const dated = new Set(edgesOf(wanted.roads));
  const drawn = new Set(edgesOf(shown.roads));
  for (const e of drawn) if (!dated.has(e)) out.push(`road edge ${e} shows before its date`);
  for (const e of edgesOf(wanted.roads.filter(through))) if (!drawn.has(e)) out.push(`great road edge ${e} is held back`);
  for (const key of ["blocks", "squares", "labels"] as const) {
    const allowed = new Set(wanted[key].map((x) => JSON.stringify(x)));
    for (const x of shown[key]) if (!allowed.has(JSON.stringify(x))) out.push(`${key} ${x.id} is not the dated one`);
  }

  // A lot's frontage lies on its street, so the stretch of that street in front of it must be drawn.
  const roads = new Map(m.roads.map((r) => [r.id, r]));
  const points = new Set(shown.roads.flatMap((r) => r.points.map((p) => `${r.id.split(":")[0]} ${p}`)));
  for (const lot of m.lots) {
    const road = roads.get(lot.road);
    if (lot.born > t || !road) continue;
    const [[ax, ay], [bx, by]] = lot.frontage;
    const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
    let best = 14;
    let at = -1;
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [[px, py], [qx, qy]] = [road.points[i], road.points[i + 1]];
      const share = Math.max(0, Math.min(1, ((x - px) * (qx - px) + (y - py) * (qy - py)) / ((qx - px) ** 2 + (qy - py) ** 2 || 1)));
      const gap = Math.hypot(x - px - share * (qx - px), y - py - share * (qy - py));
      if (gap < best) [best, at] = [gap, i];
    }
    if (at < 0 || Math.max(road.since[0][at], road.since[0][at + 1]) > t) continue;
    if (!points.has(`${road.id} ${road.points[at]}`) || !points.has(`${road.id} ${road.points[at + 1]}`)) {
      out.push(`lot ${lot.id} fronts an undrawn stretch of ${road.id}`);
    }
  }
  return out;
}

// ---- What a later moment may not change ----

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const withoutKeys = <T extends object>(value: T, ...keys: string[]): object =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
const byId = <T extends { id: string }>(list: readonly T[]) => new Map(list.map((e) => [e.id, e]));

/** Everything the earlier moment showed that the later one lost or changed, by name. */
function lapses(a: TownModel, b: TownModel, t2: number): string[] {
  const out: string[] = [];
  const miss = (what: string, id: string) => out.push(`${what} ${id} is gone`);
  const differ = (what: string, id: string) => out.push(`${what} ${id} changed`);

  if (!same(a.dwellingBorn, b.dwellingBorn.slice(0, a.dwellingBorn.length))) out.push("dwelling births rewritten");

  const edges = (m: TownModel) =>
    new Set(
      m.roads.flatMap((r) =>
        r.points.slice(1).map((p, i) => `${r.id.split(":")[0]} ${r.points[i].join(",")} ${p.join(",")}`),
      ),
    );
  const later = edges(b);
  for (const e of edges(a)) if (!later.has(e)) out.push(`road edge ${e} is gone`);

  const bridges = byId(b.bridges);
  for (const x of a.bridges) {
    const y = bridges.get(x.id);
    if (!y) miss("bridge", x.id);
    else if (!same(withoutKeys(x, "stages"), withoutKeys(y, "stages"))) differ("bridge", x.id);
    else if (y.stages[0].born < x.stages[0].born) differ("bridge stage", x.id);
    else if (y.stages[0].born === x.stages[0].born && !same(x.stages, y.stages)) differ("bridge stage", x.id);
  }

  const blocks = byId(b.blocks);
  for (const x of a.blocks) {
    const y = blocks.get(x.id);
    if (!y) {
      if (!(x.gone <= t2)) miss("block", x.id);
    } else if (!same(withoutKeys(x, "ward"), withoutKeys(y, "ward"))) differ("block", x.id);
    else if (x.ward !== null && x.ward !== y.ward) differ("block ward", x.id);
  }

  const lots = byId(b.lots);
  for (const x of a.lots) {
    const y = lots.get(x.id);
    if (!y) miss("lot", x.id);
    else if (!same(withoutKeys(x, "ward"), withoutKeys(y, "ward"))) differ("lot", x.id);
    else if (x.ward !== null && x.ward !== y.ward) differ("lot ward", x.id);
  }

  const buildings = byId(b.buildings);
  for (const x of a.buildings) {
    const y = buildings.get(x.id);
    if (!y) miss("building", x.id);
    else if (!same(withoutKeys(x, "parts"), withoutKeys(y, "parts"))) differ("building", x.id);
    else if (!same(x.parts, y.parts.slice(0, x.parts.length))) differ("building parts", x.id);
  }

  const landmarks = byId(b.landmarks);
  for (const x of a.landmarks) {
    const y = landmarks.get(x.id);
    if (!y) miss("landmark", x.id);
    else if (!same(withoutKeys(x, "stages"), withoutKeys(y, "stages"))) differ("landmark", x.id);
    else if (y.stages[0].born < x.stages[0].born) differ("landmark stage", x.id);
    else if (y.stages[0].born === x.stages[0].born && !same(x.stages, y.stages)) differ("landmark stage", x.id);
  }

  const squares = byId(b.squares);
  for (const x of a.squares) {
    const y = squares.get(x.id);
    if (!y) miss("square", x.id);
    else if (y.stages[0].born < x.stages[0].born) differ("square stage", x.id);
    else if (y.stages[0].born === x.stages[0].born && !same(x.stages, y.stages)) differ("square stage", x.id);
  }

  const walls = byId(b.walls);
  for (const x of a.walls) {
    const y = walls.get(x.id);
    if (!y) miss("wall", x.id);
    else if (!same(x, y)) differ("wall (gates, towers, kind or runs)", x.id);
  }

  const wards = byId(b.wards);
  for (const x of a.wards) {
    const y = wards.get(x.id);
    if (!y) miss("ward", x.id);
    else if (!same(x, y)) differ("ward", x.id);
  }

  const kept = (xs: readonly (Dated & { gone: number })[], ys: readonly (Dated & { gone: number })[], what: string) => {
    const now = new Set(ys.map((y) => JSON.stringify(y)));
    for (const x of xs) if (x.gone > t2 && !now.has(JSON.stringify(x))) out.push(`${what} ${JSON.stringify(x).slice(0, 60)} is gone`);
  };
  kept(a.outskirts.fields, b.outskirts.fields, "field");
  kept(a.outskirts.hedges, b.outskirts.hedges, "hedge");

  const trees = (m: TownModel) => {
    const keys = new Map<string, number>();
    for (let i = 0; i < m.outskirts.trees.length; i += 6) {
      const key = m.outskirts.trees.slice(i, i + 6).join(",");
      keys.set(key, (keys.get(key) ?? 0) + 1);
    }
    return keys;
  };
  const treesLater = trees(b);
  for (const [key, count] of trees(a)) {
    const gone = Number(key.split(",")[4]);
    if (gone > t2 && (treesLater.get(key) ?? 0) < count) out.push(`tree ${key} is gone`);
  }
  if (!same(a.outskirts.relief, b.outskirts.relief)) out.push("relief changed");

  const labels = byId(b.labels);
  for (const x of a.labels) {
    const y = labels.get(x.id);
    if (!y) miss("label", x.id);
    else if (!same(withoutKeys(x, "texts"), withoutKeys(y, "texts"))) differ("label (kind, place, ref or span)", x.id);
    else if (y.texts[0].born < x.texts[0].born) differ("label text", x.id);
    else if (y.texts[0].born === x.texts[0].born && y.texts[0].text !== x.texts[0].text) differ("label text", x.id);
  }
  return out;
}

describe.each(SEEDS)("growth is identity: $name", ({ make }) => {
  let model: TownModel;
  let before = "";
  beforeAll(() => {
    model = make();
    before = JSON.stringify(model);
  }, 60_000);

  it("is a town with every part the promise covers, so the checks below have something to drop", () => {
    // Fails if a fixture loses its river, bridge, mill, docks, wards, orchards or district names, which would
    // let a planted bug on that part slip through unseen.
    expect(model.water.some((w) => w.kind === "river")).toBe(true);
    expect(model.bridges.length).toBeGreaterThan(0);
    expect(model.landmarks.map((l) => l.kind)).toEqual(expect.arrayContaining(["mill", "docks", "temple", "keep"]));
    expect(model.landmarks.some((l) => l.stages.length > 1)).toBe(true);
    expect(model.squares.some((s) => s.stages.length > 1)).toBe(true);
    expect(model.walls.length).toBeGreaterThanOrEqual(3);
    expect(model.walls.every((w) => w.gates.length > 0 && w.towers.length > 0)).toBe(true);
    expect(model.wards.some((w) => w.born > 0.9)).toBe(true);
    expect(model.lots.some((l) => l.born > 0.9 && l.garden)).toBe(true);
    expect(model.buildings.some((b) => b.parts.some((p) => p.born > 0.9))).toBe(true);
    expect(model.labels.some((l) => l.kind === "district")).toBe(true);
    expect(model.blocks.some((b) => b.gone < 2)).toBe(true);
    expect(model.outskirts.fields.some((f) => f.gone < 2)).toBe(true);
    const kinds = new Set<number>();
    for (let i = 5; i < model.outskirts.trees.length; i += 6) kinds.add(model.outskirts.trees[i]);
    expect(kinds.has(2)).toBe(true);
    // Growth reaches the top of the slider, or "at 50,000" would be a small town.
    expect(model.capacity).toBeGreaterThan(49000);
  });

  it("shows, at every population, the full model cut at that moment, less only what nothing needs yet", () => {
    const failures: string[] = [];
    for (const p of POPULATIONS) {
      const t = bornForPopulation(p);
      const shown = townAt(model, t);
      const wanted = cut(model, t);
      for (const key of Object.keys(wanted) as (keyof TownModel)[]) {
        if (!HELD_BACK.has(key) && !same(shown[key], wanted[key])) failures.push(`${p} souls: ${key} differs from the cut`);
      }
      for (const lapse of beyond(model, shown, wanted, t)) failures.push(`${p} souls: ${lapse}`);
    }
    expect(failures.slice(0, 20)).toEqual([]);
  }, 60_000);

  it("never changes or loses at a later population what an earlier one showed", () => {
    const failures: string[] = [];
    let earlier = townAt(model, bornForPopulation(POPULATIONS[0]));
    for (const p of POPULATIONS.slice(1)) {
      const t = bornForPopulation(p);
      const later = townAt(model, t);
      for (const lapse of lapses(earlier, later, t)) failures.push(`by ${p} souls: ${lapse}`);
      earlier = later;
    }
    expect(failures.slice(0, 20)).toEqual([]);
  }, 60_000);

  it("leaves the model itself untouched however many moments are cut from it", () => {
    for (const p of POPULATIONS) townAt(model, bornForPopulation(p));
    expect(JSON.stringify(model) === before).toBe(true);
  }, 60_000);
});
