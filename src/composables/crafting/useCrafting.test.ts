import { describe, expect, it, vi } from "vitest";
import { buildStarterRecipeChildRows, seedRecipeChildren, type RecipeChildWriters } from "./useCrafting";
import type { StarterRecipeDef } from "@/data/starterRecipes";

function recipe(overrides: Partial<StarterRecipeDef> = {}): StarterRecipeDef {
  return {
    name: "Improvised Torch",
    description: "A crude but reliable light source.",
    discipline: "woodcraft",
    dc: 8,
    crafting_time: 10,
    crafting_time_unit: "minutes",
    requires_proficiency: false,
    requires_tools: false,
    ingredients: [{ tags: ["wood"], quantity: 1 }],
    outputs: [{ name: "Torch", quantity: 3 }],
    ...overrides,
  };
}

describe("buildStarterRecipeChildRows", () => {
  it("correlates each recipe's children to its id by array position", () => {
    const defs = [
      recipe({ name: "Torch", outputs: [{ name: "Torch", quantity: 3 }] }),
      recipe({ name: "Torch", outputs: [{ name: "Torch", quantity: 3 }] }), // duplicate name on purpose
    ];
    const { ingredientRows, outputRows } = buildStarterRecipeChildRows(
      defs,
      ["recipe-a", "recipe-b"],
      new Map([["Torch", "item-torch"]]),
    );

    expect(ingredientRows.map((r) => r.recipe_id)).toEqual(["recipe-a", "recipe-b"]);
    expect(outputRows.map((r) => r.recipe_id)).toEqual(["recipe-a", "recipe-b"]);
  });

  it("drops outputs whose item wasn't found/created in the vault or the library", () => {
    const defs = [recipe({ outputs: [{ name: "Torch", quantity: 3 }, { name: "Unknown Thing", quantity: 1 }] })];
    const { outputRows } = buildStarterRecipeChildRows(defs, ["recipe-a"], new Map([["Torch", "item-torch"]]));
    expect(outputRows).toEqual([{ recipe_id: "recipe-a", item_id: "item-torch", library_item_id: null, base_library_item_id: null, quantity: 3, position: 0 }]);
  });

  it("falls back to a shared library reference when the vault map has no match (#819)", () => {
    // "Craft Leather Barding" outputs "Leather Barding", which only exists
    // as library_items — the vault map is empty for it.
    const defs = [recipe({ name: "Craft Leather Barding", outputs: [{ name: "Leather Barding", quantity: 1 }] })];
    const { outputRows } = buildStarterRecipeChildRows(
      defs,
      ["recipe-a"],
      new Map(), // nothing in the vault
      new Map([["Leather Barding", "srd_grimoire_bundled_leather_barding"]]),
    );
    expect(outputRows).toEqual([
      { recipe_id: "recipe-a", item_id: null, library_item_id: "srd_grimoire_bundled_leather_barding", base_library_item_id: null, quantity: 1, position: 0 },
    ]);
  });

  it("prefers an existing vault item over the library when a name resolves to both", () => {
    const defs = [recipe({ outputs: [{ name: "Torch", quantity: 3 }] })];
    const { outputRows } = buildStarterRecipeChildRows(
      defs,
      ["recipe-a"],
      new Map([["Torch", "item-torch"]]),
      new Map([["Torch", "srd_grimoire_bundled_torch"]]),
    );
    expect(outputRows).toEqual([{ recipe_id: "recipe-a", item_id: "item-torch", library_item_id: null, base_library_item_id: null, quantity: 3, position: 0 }]);
  });

  it("carries ingredient tags/quantity through untouched with item_id null", () => {
    const defs = [recipe({ ingredients: [{ tags: ["wood", "cloth"], quantity: 2 }] })];
    const { ingredientRows } = buildStarterRecipeChildRows(defs, ["recipe-a"], new Map());
    expect(ingredientRows).toEqual([
      { recipe_id: "recipe-a", item_id: null, tags: ["wood", "cloth"], quantity: 2, position: 0 },
    ]);
  });

  it("numbers each recipe's outputs and ingredients in list order, so the first is the primary", () => {
    const defs = [
      recipe({
        ingredients: [{ tags: ["wood"], quantity: 1 }, { tags: ["string"], quantity: 2 }],
        outputs: [{ name: "Unknown Thing", quantity: 1 }, { name: "Shortbow", quantity: 1 }, { name: "Arrow", quantity: 20 }],
      }),
    ];
    const { ingredientRows, outputRows } = buildStarterRecipeChildRows(
      defs,
      ["recipe-a"],
      new Map([["Shortbow", "item-bow"], ["Arrow", "item-arrow"]]),
    );
    expect(ingredientRows.map((r) => r.position)).toEqual([0, 1]);
    // The dropped output does not leave a hole at 0.
    expect(outputRows.map((r) => [r.item_id, r.position])).toEqual([["item-bow", 0], ["item-arrow", 1]]);
  });

  it("omits modifier rows when a recipe has none", () => {
    const defs = [recipe({ modifiers: undefined }), recipe({ modifiers: [{ description: "Fine tools", bonus: 2 }] })];
    const { modifierRows } = buildStarterRecipeChildRows(defs, ["recipe-a", "recipe-b"], new Map());
    expect(modifierRows).toEqual([{ recipe_id: "recipe-b", description: "Fine tools", bonus: 2 }]);
  });

  it("returns empty arrays for an empty recipe list", () => {
    expect(buildStarterRecipeChildRows([], [], new Map())).toEqual({
      ingredientRows: [], outputRows: [], modifierRows: [],
    });
  });
});

/** Fake writers for seedRecipeChildren — real ones hit supabase; these let
 *  the rollback orchestration be tested without a supabase double. */
function fakeWriters(overrides: Partial<RecipeChildWriters> = {}): RecipeChildWriters {
  return {
    insertIngredients: vi.fn<RecipeChildWriters["insertIngredients"]>().mockResolvedValue({ error: null }),
    insertOutputs: vi.fn<RecipeChildWriters["insertOutputs"]>().mockResolvedValue({ error: null }),
    insertModifiers: vi.fn<RecipeChildWriters["insertModifiers"]>().mockResolvedValue({ error: null }),
    deleteRecipes: vi.fn<RecipeChildWriters["deleteRecipes"]>().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("seedRecipeChildren", () => {
  it("rolls back exactly the given recipe ids and rethrows the original error when a child batch fails", async () => {
    const writers = fakeWriters({
      insertOutputs: vi.fn<RecipeChildWriters["insertOutputs"]>().mockResolvedValue({ error: new Error("outputs insert failed") }),
    });
    const defs = [recipe({ outputs: [{ name: "Torch", quantity: 3 }] })];

    await expect(
      seedRecipeChildren(defs, ["recipe-a"], new Map([["Torch", "item-torch"]]), writers),
    ).rejects.toThrow("outputs insert failed");

    expect(writers.deleteRecipes).toHaveBeenCalledOnce();
    expect(writers.deleteRecipes).toHaveBeenCalledWith(["recipe-a"]);
    // Ingredients ran (batched before outputs); modifiers never got a chance to.
    expect(writers.insertIngredients).toHaveBeenCalled();
    expect(writers.insertModifiers).not.toHaveBeenCalled();
  });

  it("does not delete anything when every child batch succeeds", async () => {
    const writers = fakeWriters();
    await seedRecipeChildren([recipe()], ["recipe-a"], new Map([["Torch", "item-torch"]]), writers);
    expect(writers.deleteRecipes).not.toHaveBeenCalled();
  });

  it("preserves the original error even when the rollback delete itself fails", async () => {
    const writers = fakeWriters({
      insertOutputs: vi.fn<RecipeChildWriters["insertOutputs"]>().mockResolvedValue({ error: new Error("outputs insert failed") }),
      deleteRecipes: vi.fn<RecipeChildWriters["deleteRecipes"]>().mockRejectedValue(new Error("delete also failed")),
    });
    await expect(
      seedRecipeChildren([recipe()], ["recipe-a"], new Map([["Torch", "item-torch"]]), writers),
    ).rejects.toThrow("outputs insert failed");
  });

  it("rolls back on a recipe/import-length mismatch too, deleting only the ids it was given", async () => {
    const writers = fakeWriters();
    await expect(
      seedRecipeChildren([recipe(), recipe()], ["only-one-id"], new Map(), writers),
    ).rejects.toThrow("mismatch");
    expect(writers.deleteRecipes).toHaveBeenCalledOnce();
    expect(writers.deleteRecipes).toHaveBeenCalledWith(["only-one-id"]);
    expect(writers.insertIngredients).not.toHaveBeenCalled();
  });

  it("asks the database to delete nothing when no recipe was created to roll back", async () => {
    const writers = fakeWriters();
    await expect(seedRecipeChildren([recipe()], [], new Map(), writers)).rejects.toThrow("mismatch");
    expect(writers.deleteRecipes).not.toHaveBeenCalled();
  });

  it("is a no-op — no writers called, nothing to roll back — for an empty import", async () => {
    const writers = fakeWriters();
    await seedRecipeChildren([], [], new Map(), writers);
    expect(writers.insertIngredients).not.toHaveBeenCalled();
    expect(writers.deleteRecipes).not.toHaveBeenCalled();
  });
});
