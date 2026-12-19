import { describe, expect, it } from "vitest";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { parsePlaceRecipe, stampRecipe } from "@/mapwright/public/placeRecipe";

const recipe = startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null });
const view = { cx: 12, cy: -30, width: 900 };

describe("the view a map was kept with", () => {
  it("comes back with the stored recipe, and survives a move of the picture", () => {
    // Bug: the next open reading the pins through today's framing.
    const kept = parsePlaceRecipe(stampRecipe(recipe, "https://x/a.webp", view))!;
    expect(kept.keptView).toEqual(view);
    expect(parsePlaceRecipe(stampRecipe(kept, "https://y/a.webp"))?.keptView).toEqual(view);
  });

  it("is left out when it is not a view pins could be read through", () => {
    // Bug: an imported file's zero width putting every pin at infinity.
    for (const keptView of [{ cx: 0, cy: 0, width: 0 }, { cx: 0, cy: 0 }, { cx: 1e12, cy: 0, width: 5 }]) {
      expect(parsePlaceRecipe({ ...recipe, keptView })).not.toHaveProperty("keptView");
    }
  });
});
