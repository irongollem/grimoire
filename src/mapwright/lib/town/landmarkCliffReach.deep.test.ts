/*
 * Which strokes move a keep on a painted cliff, and which leave it where it stands (#1456).
 */

import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Stroke, TownStrokeKind } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const recipe = (over: Partial<TownRecipe> = {}): TownRecipe => ({
  seed: 1456,
  strokes: [],
  pins: [],
  population: 1000,
  order: null,
  sprawl: 0.5,
  fortification: 0,
  greenery: 0.5,
  locks: [],
  ...over,
});

describe("a keep on a painted cliff", { timeout: 60_000 }, () => {
  const whole = (seed: number, strokes: Stroke<TownStrokeKind>[] = []) => townFor(recipe({ seed, strokes, population: 2600, fortification: 0.5 }));

  it("re-sites the keep when a stroke does cover its footprint (the guard is not a blanket freeze)", () => {
    // Bug: the stops-short rule keeping every landmark, so a pond painted over the keep left the castle standing in the water.
    const keep = whole(13).landmarks.find((l) => l.kind === "keep");
    if (!keep) throw new Error("no keep");
    const [kx, ky] = keep.at;
    const mark: Stroke<TownStrokeKind> = { id: "s", kind: "water", radius: 40, paths: [[[Math.round(kx - 70), Math.round(ky)], [Math.round(kx + 70), Math.round(ky)]]] };
    const painted = whole(13, [mark]).landmarks.find((l) => l.kind === "keep");
    expect(painted === undefined || JSON.stringify(painted.at) !== JSON.stringify(keep.at)).toBe(true);
  });

  it("is the same keep as before for a town with no cliff, and for a cliff far out of the keep's ring", () => {
    // Bug: the crest search disturbing every town that has no cliff painted in reach.
    for (const seed of [13]) {
      const [cx, cy] = whole(seed).centre;
      const far: Stroke<TownStrokeKind> = { id: "c", kind: "cliff", radius: 20, paths: [[[cx + 560, cy + 560], [cx + 640, cy + 560]]] };
      const keepOf = (m: ReturnType<typeof whole>) => m.landmarks.find((l) => l.kind === "keep")?.at;
      const bare = keepOf(whole(seed));
      expect(keepOf(whole(seed, [far])), `${seed}`).toEqual(bare);
    }
  });
});
