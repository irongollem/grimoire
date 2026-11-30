import type { Tables } from "./database.generated.ts";
import type { AiProvenance } from "@/ai/provenance";
import type { InventionBenchEntry, InventionDraft, InventionMode, InventionStatus } from "@edge-shared/invention/types.ts";

export type CraftingDiscipline =
  | "alchemy"
  | "smithing"
  | "leathercraft"
  | "woodcraft"
  | "jewelcrafting"
  | "herbalism"
  | "poisoncraft"
  | "tinkering"
  | "cooking"
  | "scribing"
  | "forgery"
  | "brewing"
  | "weaving"
  | "masonry"
  | "painting";

/**
 * `image_url` is the DM's own picture; null shows the primary output's art instead (`resolveRecipeArt`,
 * src/lib/crafting/recipeArt.ts). `discoverable`: a player can find this recipe by experimenting (craft_experiment,
 * #1103); off keeps it secret. `audience` / `audience_members`: who it is shown to (#1292 6c). `ai_provenance` is set
 * when the recipe came from the generator; flipped by markEdited on a material edit.
 *
 * What the columns mean beyond their type:
 * - `audience`: Who the recipe is shown to: nobody, the party or the named characters (#1292 6c). Players read it
 *   with `audience_members` empty.
 */
export type CraftingRecipe = Omit<
  Tables<"crafting_recipes">,
  "discipline" | "crafting_time_unit" | "image_focal_point" | "ai_provenance"
> & {
  discipline: CraftingDiscipline;
  crafting_time_unit: "minutes" | "hours" | "days";
  image_focal_point: { x: number; y: number } | null;
  ai_provenance?: AiProvenance | null;
};

export type CraftingRecipeInsert = Omit<
  CraftingRecipe,
  "id" | "user_id" | "created_at" | "updated_at"
>;
export type CraftingRecipeUpdate = Partial<CraftingRecipeInsert>;

/**
 * At most one of `item_id` / `library_item_id` is set (a DB check constraint enforces it); resolve through
 * `src/lib/itemRef.ts`. `position` is the list order, 0 the primary result whose art a recipe shows by default; written
 * by the replace helpers from the list index, never by a caller.
 *
 * What the columns mean beyond their type:
 * - `item_id`: At most one of these is set — a DB check constraint enforces it. Resolve through `src/lib/itemRef.ts`,
 *   never by reading a column directly. the owner's own items row (uuid)
 * - `library_item_id`: shared library content (text id) — #819.
 */
export type CraftingOutput = Tables<"crafting_recipe_outputs">;

export type CraftingOutputInsert = Omit<CraftingOutput, "id" | "position">;

/**
 * Exactly one of `item_id` / `library_item_id` / `tags` must be set (resolve via `src/lib/itemRef.ts`); `tags` is a
 * tag-based ingredient: any item whose tags include ALL values. `position` 0 is the PRIMARY ingredient, ruined on a
 * critical fail; written by the replace helpers from the list index, never by a caller.
 *
 * What the columns mean beyond their type:
 * - `item_id`: Specific item required. Exactly one of item_id / library_item_id / tags must be set — resolve via
 *   `src/lib/itemRef.ts`.
 * - `library_item_id`: Shared library content required (text id) — #819.
 */
export type CraftingIngredient = Tables<"crafting_recipe_ingredients">;

export type CraftingIngredientInsert = Omit<CraftingIngredient, "id" | "position">;

export type CraftingModifier = Tables<"crafting_recipe_modifiers">;

export type CraftingModifierInsert = Omit<CraftingModifier, "id">;

export type CraftingOutcome = "success" | "fail" | "ruin";

export interface CraftingAttemptResult {
  roll: number;
  total: number;
  diff: number;
  outcome: CraftingOutcome;
  hasDisadvantage: boolean;
  roll2?: number; // second roll when disadvantage applies
}

// ── AI invention (#1103) ──────────────────────────────────────────────────────
// The shape of `crafting_inventions.draft` is defined once, beside the invent-recipe validator
// that writes it; a hand-kept copy here would drift from it silently, and parseInvention throws
// on anything it does not expect.
export type {
  InventionBenchEntry,
  InventionDraft,
  InventionIngredient,
  InventionMechanic,
  InventionMode,
  InventionOutput,
  InventionStatus,
} from "@edge-shared/invention/types.ts";

/** A `crafting_inventions` row. */
export type CraftingInvention = Omit<
  Tables<"crafting_inventions">,
  "discipline" | "mode" | "bench" | "draft" | "status" | "ai_provenance"
> & {
  discipline: CraftingDiscipline;
  mode: InventionMode;
  bench: InventionBenchEntry[];
  draft: InventionDraft;
  status: InventionStatus;
  ai_provenance: AiProvenance;
};
