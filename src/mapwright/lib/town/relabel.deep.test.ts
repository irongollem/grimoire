/*
 * A town grown under one site name answers for another (#1456): the device and the worker keep one model a recipe
 * whatever a window is called.
 */
import { describe, expect, it, vi } from "vitest";
import { generateTown } from "@/mapwright/lib/town/generate";
import { relabelTown } from "@/mapwright/lib/town/names";
import type { TownLock, TownRecipe } from "@/mapwright/public/town";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const lock: TownLock = {
  id: "l",
  ring: [[900, 900], [940, 900], [940, 940], [900, 940]],
  roads: [],
  lots: [],
  buildings: [],
  landmarks: [],
  squares: [],
  walls: [],
  trees: [],
  names: {},
};

const recipe = (name: string | undefined, over: Partial<TownRecipe> = {}): TownRecipe => ({
  seed: 7,
  strokes: [],
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
  ...(name !== undefined && { site: { name } }),
  ...over,
});

const townText = (model: ReturnType<typeof generateTown>) => model.labels.find((l) => l.id === "town")?.texts.map((t) => t.text);

describe("a town relabelled is the town grown under that name", () => {
  it.each<[string, Partial<TownRecipe>, string]>([
    ["plain", {}, "Old Ward"],
    ["locked", { locks: [{ ...lock, names: { town: [{ born: 0, text: "Heldham" }] } }] }, "Heldham"],
    ["locked and overridden", { locks: [{ ...lock, names: { town: [{ born: 0, text: "Heldham" }] } }], names: { town: "Ownham" } }, "Ownham"],
  ])("%s (bug: the held model keeps the first window's name, or loses the DM's own)", (_case, over, expected) => {
    const held = generateTown(recipe("Docks", over));
    const before = townText(held);
    const relabelled = relabelTown(held, recipe("Old Ward", over));
    expect(relabelled).toEqual(generateTown(recipe("Old Ward", over)));
    expect(townText(relabelled)).toEqual([expected]);
    expect(townText(held)).toEqual(before);
  });

  it("goes back to the seed's own name (bug: a window with no name keeps the last one's)", () => {
    expect(relabelTown(generateTown(recipe("Docks")), recipe(undefined))).toEqual(generateTown(recipe(undefined)));
  });
});
