import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import type { TownRecipe } from "@/mapwright/public/town";

/* A river as a land hands it down: wide, bending past the centre, with claimed ground beside the landing. */
const recipe: TownRecipe = {
  seed: 2916020740,
  strokes: [],
  pins: [],
  locks: [],
  population: 2800,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.7,
  site: {
    rivers: [{ enter: [1890, -2582], via: [57, 19], leave: [0, 3200], width: 90, name: "River Yar" }],
    roads: [{ bearing: 0.0155 }, { bearing: -2.44 }],
  },
};

// Grows a whole town, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 120_000 });

describe("a road from across the site's river", () => {
  it("comes over a bridge (bug: the bridge dropped, and the road came in on the near bank)", () => {
    const town = townFor(recipe);
    expect(town.bridges).toHaveLength(1);
  });
});
