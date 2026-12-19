/*
 * A town is stored as its recipe and drawn again from it (#1456 decision 9). These pin every number of two
 * models. A change here redraws stored maps: change one only on purpose. lib/determinism.test.ts scans the
 * source for what would make another machine disagree.
 */
import { describe, expect, it, vi } from "vitest";
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { testGround } from "@/mapwright/lib/town/testGround";
import type { TownModel, TownRecipe } from "@/mapwright/public/town";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const recipe: TownRecipe = {
  seed: 1456,
  strokes: [],
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
};

/** FNV-1a over the exact bytes of every number, in the model's own order, so one bit of difference shows. */
function fold(model: TownModel): number {
  const numbers: number[] = [];
  const walk = (value: unknown) => {
    if (typeof value === "number") numbers.push(value);
    else if (value !== null && typeof value === "object") for (const v of Object.values(value)) walk(v);
  };
  walk(model);
  let h = 0x811c9dc5;
  for (const byte of new Uint8Array(new Float64Array(numbers).buffer)) h = Math.imul(h ^ byte, 0x01000193);
  return h >>> 0;
}

describe("a stored town draws as it did", { timeout: 40_000 }, () => {
  it("on flat ground, apart from the kernel's noise", () => {
    // Bug: an innocent refactor of a stage.
    expect(fold(townOnGround(recipe, testGround({ river: { y: 60, halfWidth: 12 } })))).toBe(3185619261);
  });

  it("on its own land", () => {
    // Bug: the same in the ground, the water or the kernel under it.
    expect(fold(generateTown(recipe))).toBe(3968273486);
  });
});
