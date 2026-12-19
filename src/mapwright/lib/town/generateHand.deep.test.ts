/*
 * What the DM pins and brushes, and a town grown far past the usual size (#1456).
 */

import { describe, expect, it, vi } from "vitest";
import { townFor, townOnFor } from "@/mapwright/lib/town/townMemo";
import { makeGround } from "@/mapwright/lib/town/ground";
import { MAX_BORN, MAX_SOULS, SOULS_PER_DWELLING } from "@/mapwright/lib/town/params";
import { testGround } from "@/mapwright/lib/town/testGround";
import { populationAt, sheetFor } from "@/mapwright/lib/town/view";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { NEVER, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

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

const flat = testGround();

/** On flat dry ground: cheap, for what does not depend on the land. */
const onFlat = (over: Partial<TownRecipe> = {}) => townOnFor(recipe(over), flat);

/** On the recipe's own land, river and all. */
const onLand = (over: Partial<TownRecipe> = {}) => townFor(recipe(over));

/** A copy without any date, so two things compare by shape alone. */
const shape = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (key, v: unknown) => (key === "born" ? undefined : v)));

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
