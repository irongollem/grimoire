/*
 * Where a grown city writes its ward and belt names (#1456).
 */

import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { segmentHit } from "@/mapwright/lib/town/geom";
import { type TownRecipe } from "@/mapwright/public/town";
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

describe("a ward's name sits on the ward's own lots", { timeout: 60_000 }, () => {
  const seg = (pts: Point[]) => pts.slice(1).map((b, i): [Point, Point] => [pts[i], b]);
  const centroid = (ring: Point[]): Point => [
    ring.reduce((s, p) => s + p[0], 0) / ring.length,
    ring.reduce((s, p) => s + p[1], 0) / ring.length,
  ];
  // 60 m: about two blocks, so a name at the edge of its ward may overhang the last row of lots, never a district.
  const NEAR = 60;
  const craftsChecked: string[] = [];

  it.each([1, 2])("seed %i: every ward label and both ends of its span are on its lots' bank", (seed) => {
    // Bug: a ward named at its seed, which can lie across the river from where its lots are (Guild Ward south
    // of the river, away from its ward).
    const model = townFor(recipe({ seed }));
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
    expect(craftsChecked.length).toBeGreaterThan(0);
  });
});

describe("a belt's name stands among the houses of the belt", { timeout: 60_000 }, () => {
  const centroid = (ring: Point[]): Point => [
    ring.reduce((s, p) => s + p[0], 0) / ring.length,
    ring.reduce((s, p) => s + p[1], 0) / ring.length,
  ];
  // About one block: the belt's own houses are the nearest ground to a name that stands on it.
  const NEAR = 45;
  const cases = [42, 7];
  it.each(cases)("seed %i: Inner City and Outer City and both ends of their span are by houses", (seed) => {
    // Bug: the name set where the belt is widest as seen from the centre, which on a bank the town has hardly
    // reached is empty fields (seed 42 at 50,000 lettered OUTER CITY in the fields south of the river).
    const model = townFor(recipe({ seed }));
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
