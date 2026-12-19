/*
 * What a choice may change (#1456): a slider only what it is about, a pin or a brushed river only what is round it,
 * and a city of 50,000 keeps its dates and names.
 */

import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { type TownModel, type TownRecipe } from "@/mapwright/public/town";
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

/** On the recipe's own land, river and all. */
const onLand = (over: Partial<TownRecipe> = {}) => townFor(recipe(over));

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
