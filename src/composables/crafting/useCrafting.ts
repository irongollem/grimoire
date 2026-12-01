import { computed, toValue, type MaybeRefOrGetter, type Ref } from "vue";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { useCampaignStore } from "@/stores/campaign";
import { useTableUiStore } from "@/aiTable/public/table";
import { campaignScopeFilter } from "@/composables/campaign/campaignLibraryScope";
import type {
  CraftingRecipe,
  CraftingRecipeInsert,
  CraftingRecipeUpdate,
  CraftingIngredient,
  CraftingIngredientInsert,
  CraftingModifier,
  CraftingModifierInsert,
  CraftingOutput,
  CraftingOutputInsert,
  CraftingAttemptResult,
} from "@/types/crafting.types";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import type { RollArgs } from "@/composables/party/characterRolls";
import { useParty } from "@/composables/party/useParty";
import { useRollsAtTheRoll } from "@/composables/party/useRollsAtTheRoll";
import type { AbilityKey } from "@/systems/dnd5e/engine/effects.types";
import { isFineResult } from "@/lib/crafting/qualityRules";
import { inventoryItemRef } from "@/lib/itemRef";
import type { StarterRecipeDef } from "@/data/starterRecipes";
import { WORKSHOP_LIBRARY_EQUIVALENTS } from "@/data/workshopLibraryEquivalents";
import { gameSystemEdition } from "@/systems/registry";
import { queueEmbeddingsInBackground } from "@/lib/queueEmbeddings";
import { nobodyAudience, wholePartyAudience } from "@/lib/reveal";
import { deleteUnreferencedByPublicUrl } from "@/lib/storage/deleteUnreferenced";

const RECIPES_KEY    = "crafting-recipes";
const INGREDIENTS_KEY = "crafting-ingredients";
const MODIFIERS_KEY  = "crafting-modifiers";
const OUTPUTS_KEY    = "crafting-outputs";

// ── Fetch helpers ────────────────────────────────────────────────────────────

async function fetchRecipes(campaignId: string): Promise<CraftingRecipe[]> {
  const { data, error } = await supabase
    .from("crafting_recipes")
    .select("*")
    .eq("campaign_id", campaignId)
    .order("name", { ascending: true });
  if (error) throw error;
  return data as CraftingRecipe[];
}

async function fetchRecipe(id: string): Promise<CraftingRecipe> {
  const { data, error } = await supabase
    .from("crafting_recipes")
    .select("*")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data as CraftingRecipe;
}

async function fetchIngredients(recipeId: string): Promise<CraftingIngredient[]> {
  const { data, error } = await supabase
    .from("crafting_recipe_ingredients")
    .select("*")
    .eq("recipe_id", recipeId)
    .order("position");
  if (error) throw error;
  return data as CraftingIngredient[];
}

async function fetchModifiers(recipeId: string): Promise<CraftingModifier[]> {
  const { data, error } = await supabase
    .from("crafting_recipe_modifiers")
    .select("*")
    .eq("recipe_id", recipeId);
  if (error) throw error;
  return data as CraftingModifier[];
}

async function fetchOutputs(recipeId: string): Promise<CraftingOutput[]> {
  const { data, error } = await supabase
    .from("crafting_recipe_outputs")
    .select("*")
    .eq("recipe_id", recipeId)
    .order("position");
  if (error) throw error;
  return data as CraftingOutput[];
}

/** A vault item a visible recipe makes or takes, as `get_craftable_output_items` projects it. */
export interface CraftableItem {
  id: string;
  name: string;
  image_url: string | null;
  image_focal_point: { x: number; y: number } | null;
}

// Name and picture of items a recipe produces or consumes, for recipes the caller can
// access. A player shared a recipe can't read its output item under RLS, so the recipe
// card fell back to "Unknown item" and a craft inserted an empty-name row — this
// projection exposes just id, name and picture (not secret; the shared recipe
// advertises its output, and its card shows the output's art).
async function fetchCraftableOutputItems(campaignId: string): Promise<CraftableItem[]> {
  const { data, error } = await supabase.rpc("get_craftable_output_items", { p_campaign_id: campaignId });
  if (error) throw error;
  return (data ?? []) as CraftableItem[];
}

// ── Mutation helpers ─────────────────────────────────────────────────────────

async function createRecipe(recipe: CraftingRecipeInsert): Promise<CraftingRecipe> {
  const user = getCurrentUser();
  const { data, error } = await supabase
    .from("crafting_recipes")
    .insert({ ...recipe, user_id: user!.id })
    .select()
    .single();
  if (error) throw error;
  return data as CraftingRecipe;
}

async function updateRecipe(id: string, update: CraftingRecipeUpdate): Promise<CraftingRecipe> {
  const { data, error } = await supabase
    .from("crafting_recipes")
    .update(update)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data as CraftingRecipe;
}

async function deleteRecipe(recipe: Pick<CraftingRecipe, "id" | "image_url">): Promise<void> {
  const { error } = await supabase.from("crafting_recipes").delete().eq("id", recipe.id);
  if (error) throw error;
  // A campaign copy or backup restore can share the file, so only an unused one goes.
  await deleteUnreferencedByPublicUrl({ urls: [recipe.image_url] });
}

// Replace all ingredients for a recipe
async function replaceIngredients(
  recipeId: string,
  ingredients: Omit<CraftingIngredientInsert, "recipe_id">[],
): Promise<void> {
  const { error: delErr } = await supabase
    .from("crafting_recipe_ingredients")
    .delete()
    .eq("recipe_id", recipeId);
  if (delErr) throw delErr;
  if (ingredients.length === 0) return;
  const { error } = await supabase
    .from("crafting_recipe_ingredients")
    .insert(ingredients.map((i, position) => ({ ...i, recipe_id: recipeId, position })));
  if (error) throw error;
}

// Replace all outputs for a recipe
async function replaceOutputs(
  recipeId: string,
  outputs: Omit<CraftingOutputInsert, "recipe_id">[],
): Promise<void> {
  const { error: delErr } = await supabase
    .from("crafting_recipe_outputs")
    .delete()
    .eq("recipe_id", recipeId);
  if (delErr) throw delErr;
  if (outputs.length === 0) return;
  const { error } = await supabase
    .from("crafting_recipe_outputs")
    .insert(outputs.map((o, position) => ({ ...o, recipe_id: recipeId, position })));
  if (error) throw error;
}

// Replace all modifiers for a recipe
async function replaceModifiers(
  recipeId: string,
  modifiers: Omit<CraftingModifierInsert, "recipe_id">[],
): Promise<void> {
  const { error: delErr } = await supabase
    .from("crafting_recipe_modifiers")
    .delete()
    .eq("recipe_id", recipeId);
  if (delErr) throw delErr;
  if (modifiers.length === 0) return;
  const { error } = await supabase
    .from("crafting_recipe_modifiers")
    .insert(modifiers.map((m) => ({ ...m, recipe_id: recipeId })));
  if (error) throw error;
}


// ── Query composables ────────────────────────────────────────────────────────

export function useCraftingRecipes() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => [RECIPES_KEY, campaignId.value] as const),
    queryFn: ({ queryKey: [, cid] }) => {
      if (cid === null) throw new Error("useCraftingRecipes fetched without a campaign");
      return fetchRecipes(cid);
    },
    enabled: () => !!campaignId.value,
  });
}

/** Player-facing: the recipes this character knows, as `get_player_recipes` answers for them (a DM at the AI table passes theirs). */
export function usePlayerCraftingRecipes() {
  const campaign = useCampaignStore();
  const tableUi = useTableUiStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => [RECIPES_KEY, campaignId.value, "player", tableUi.playingAsMemberId] as const),
    queryFn: async ({ queryKey: [, cid, , playAs] }) => {
      if (cid === null) throw new Error("usePlayerCraftingRecipes fetched without a campaign");
      const { data, error } = await supabase.rpc("get_player_recipes", {
        p_campaign_id: cid,
        p_play_as_member_id: playAs ?? undefined,
      }).overrideTypes<CraftingRecipe[], { merge: false }>();
      if (error) throw error;
      return data ?? [];
    },
    enabled: () => !!campaignId.value,
  });
}

/**
 * Map of item_id → name for the outputs and ingredients of every recipe the
 * caller can access in the active campaign. Lets a player resolve a name even
 * though they can't read the DM-owned vault item under RLS (recipe cards,
 * ingredient rows, crafted rows).
 */
export function useCraftableOutputItems() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  const query = useQuery({
    queryKey: computed(() => ["craftable-output-items", campaignId.value] as const),
    queryFn: ({ queryKey: [, cid] }) => {
      if (cid === null) throw new Error("useCraftableOutputItems fetched without a campaign");
      return fetchCraftableOutputItems(cid);
    },
    enabled: () => !!campaignId.value,
    staleTime: Infinity,
  });
  const map = computed(() => {
    const m = new Map<string, string>();
    for (const row of query.data.value ?? []) m.set(row.id, row.name);
    return m;
  });
  /** The same rows by id, picture included, for a recipe card's fallback art. */
  const items = computed(() => new Map((query.data.value ?? []).map((row) => [row.id, row])));
  return { map, items, isLoading: query.isLoading };
}

export function useCraftingRecipe(id: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => [RECIPES_KEY, toValue(id)] as const),
    queryFn: ({ queryKey: [, rid] }) => fetchRecipe(rid),
    enabled: () => !!toValue(id),
  });
}

export function useRecipeIngredients(recipeId: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => [INGREDIENTS_KEY, toValue(recipeId)] as const),
    queryFn: ({ queryKey: [, rid] }) => fetchIngredients(rid),
    enabled: () => !!toValue(recipeId),
  });
}

export function useRecipeOutputs(recipeId: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => [OUTPUTS_KEY, toValue(recipeId)] as const),
    queryFn: ({ queryKey: [, rid] }) => fetchOutputs(rid),
    enabled: () => !!toValue(recipeId),
  });
}

export function useRecipeModifiers(recipeId: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => [MODIFIERS_KEY, toValue(recipeId)] as const),
    queryFn: ({ queryKey: [, rid] }) => fetchModifiers(rid),
    enabled: () => !!toValue(recipeId),
  });
}

function batchReady(recipeIds: MaybeRefOrGetter<string[]>, isSuccess: Ref<boolean>) {
  return computed(() => toValue(recipeIds).length === 0 || isSuccess.value);
}

/**
 * Batch variants — single query per table using .in(). Each returns `map`
 * (recipeId → rows) and `ready`, true once the read has landed (or there is
 * nothing to read): an empty map before then is not "no rows", and a surface
 * that spends ingredients must not act on it.
 */
export function useAllRecipeIngredients(recipeIds: MaybeRefOrGetter<string[]>) {
  const result = useQuery({
    queryKey: computed(() => [INGREDIENTS_KEY, "batch", [...toValue(recipeIds)].sort()] as const),
    queryFn: async ({ queryKey: [, , ids] }) => {
      if (ids.length === 0) return [] as CraftingIngredient[];
      const { data, error } = await supabase
        .from("crafting_recipe_ingredients")
        .select("*")
        .in("recipe_id", ids)
        .order("position");
      if (error) throw error;
      return data as CraftingIngredient[];
    },
    enabled: () => toValue(recipeIds).length > 0,
  });
  const map = computed(() => {
    const map = new Map<string, CraftingIngredient[]>();
    for (const ing of result.data.value ?? []) {
      const list = map.get(ing.recipe_id) ?? [];
      list.push(ing);
      map.set(ing.recipe_id, list);
    }
    return map;
  });
  return { map, ready: batchReady(recipeIds, result.isSuccess) };
}

export function useAllRecipeOutputs(recipeIds: MaybeRefOrGetter<string[]>) {
  const result = useQuery({
    queryKey: computed(() => [OUTPUTS_KEY, "batch", [...toValue(recipeIds)].sort()] as const),
    queryFn: async ({ queryKey: [, , ids] }) => {
      if (ids.length === 0) return [] as CraftingOutput[];
      const { data, error } = await supabase
        .from("crafting_recipe_outputs")
        .select("*")
        .in("recipe_id", ids)
        .order("position");
      if (error) throw error;
      return data as CraftingOutput[];
    },
    enabled: () => toValue(recipeIds).length > 0,
  });
  const map = computed(() => {
    const map = new Map<string, CraftingOutput[]>();
    for (const out of result.data.value ?? []) {
      const list = map.get(out.recipe_id) ?? [];
      list.push(out);
      map.set(out.recipe_id, list);
    }
    return map;
  });
  return { map, ready: batchReady(recipeIds, result.isSuccess) };
}

export function useAllRecipeModifiers(recipeIds: MaybeRefOrGetter<string[]>) {
  const result = useQuery({
    queryKey: computed(() => [MODIFIERS_KEY, "batch", [...toValue(recipeIds)].sort()] as const),
    queryFn: async ({ queryKey: [, , ids] }) => {
      if (ids.length === 0) return [] as CraftingModifier[];
      const { data, error } = await supabase
        .from("crafting_recipe_modifiers")
        .select("*")
        .in("recipe_id", ids)
        // A ticked modifier is held by its index, so a refetch must not reorder the list.
        .order("id");
      if (error) throw error;
      return data as CraftingModifier[];
    },
    enabled: () => toValue(recipeIds).length > 0,
  });
  const map = computed(() => {
    const map = new Map<string, CraftingModifier[]>();
    for (const mod of result.data.value ?? []) {
      const list = map.get(mod.recipe_id) ?? [];
      list.push(mod);
      map.set(mod.recipe_id, list);
    }
    return map;
  });
  return { map, ready: batchReady(recipeIds, result.isSuccess) };
}

// ── Mutation composables ─────────────────────────────────────────────────────

export function useCreateRecipe() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: (recipe: Omit<CraftingRecipeInsert, "campaign_id">) =>
      createRecipe({ ...recipe, campaign_id: campaign.activeCampaignId! }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [RECIPES_KEY] }),
  });
}

export function useRevealAllRecipes() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("crafting_recipes")
        .update(wholePartyAudience())
        .eq("campaign_id", campaign.activeCampaignId!);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [RECIPES_KEY] }),
  });
}

export function useUpdateRecipe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: CraftingRecipeUpdate }) =>
      updateRecipe(id, update),
    onSuccess: (_data, { id }) => {
      queryClient.invalidateQueries({ queryKey: [RECIPES_KEY] });
      queryClient.invalidateQueries({ queryKey: [RECIPES_KEY, id] });
    },
  });
}

export function useDeleteRecipe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteRecipe,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [RECIPES_KEY] }),
  });
}

export function useReplaceIngredients() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      recipeId,
      ingredients,
    }: {
      recipeId: string;
      ingredients: Omit<CraftingIngredientInsert, "recipe_id">[];
    }) => replaceIngredients(recipeId, ingredients),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [INGREDIENTS_KEY] }),
  });
}

export function useReplaceOutputs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      recipeId,
      outputs,
    }: {
      recipeId: string;
      outputs: Omit<CraftingOutputInsert, "recipe_id">[];
    }) => replaceOutputs(recipeId, outputs),
    // The root, not just this recipe: the list's batched read (a recipe card's
    // art follows its first output) lives under it too.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [OUTPUTS_KEY] }),
  });
}

export function useReplaceModifiers() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      recipeId,
      modifiers,
    }: {
      recipeId: string;
      modifiers: Omit<CraftingModifierInsert, "recipe_id">[];
    }) => replaceModifiers(recipeId, modifiers),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [MODIFIERS_KEY] }),
  });
}


// ── Crafting attempt ─────────────────────────────────────────────────────────

/**
 * Rolls a craft and applies what it came to. The outcome decides what is spent:
 * success spends every ingredient (`ingredientConsumption`) and makes the outputs;
 * a critical failure (natural 1, or a miss by 5 or more) spends only the primary
 * ingredient (`primaryConsumption`) and returns it as a Ruined row of the same
 * name; a failure spends nothing but takes the primary ingredient one quality step down
 * (#1102). A success that beats the DC by FINE_RESULT_MARGIN makes Fine outputs.
 */
export function useAttemptCraft() {
  const queryClient = useQueryClient();
  const { promptRoll } = usePromptedRoll();
  // The crafter's d20 answers (#911 wave 4): a craft is an ability check of that character, judged by its conditions and features.
  const { data: party } = useParty();
  const withRolls = useRollsAtTheRoll();
  return useMutation({
    mutationFn: async (params: {
      recipe: CraftingRecipe;
      /** Output items to add to inventory on success */
      outputs: CraftingOutput[];
      /** Resolved names for each output (ref id → display name) — the ref may
       *  be either item_id or library_item_id, see inventoryItemRef. */
      outputItemNames: Record<string, string>;
      /** party_inventory rows a SUCCESS consumes, each with the quantity the recipe uses */
      ingredientConsumption: { id: string; qty: number }[];
      /** What a critical failure consumes: only the primary ingredient (slot 0). */
      primaryConsumption: { id: string; qty: number }[];
      /** primary ingredient's carried_by (for re-adding as ruined). Carries both
       *  reference columns: the ruined row must point at whichever the original
       *  used, and a library reference in item_id is the 22P02 of #815. */
      /**
       * The item a failed attempt ruins — **null when the recipe consumes
       * nothing**. A recipe with tools and time but no material is legitimate
       * (`RecipeEditor` requires an output, never an ingredient), and there is
       * then no ingredient to spoil. It was typed non-nullable and the caller
       * satisfied that with a `!`, so such a recipe crashed on the first
       * dereference instead of crafting.
       */
      primaryInventoryItem: { id: string; item_id: string | null; library_item_id: string | null; base_library_item_id: string | null; name: string; carried_by: string | null; campaign_id: string } | null;
      modifierBonuses: number[];
      abilityMod: number;
      /** The ability the discipline checks with, for an effect that waits on it. Unstated, such an effect is offered. */
      ability?: AbilityKey;
      profBonus: number;
      /** player has the physical tool in inventory */
      hasTools: boolean;
      partyMemberId: string;
      /** Called once the roll exists (after a physical roll is entered), before the result is saved. */
      onRolled?: () => void;
    }): Promise<CraftingAttemptResult> => {
      const {
        recipe,
        outputs,
        outputItemNames,
        ingredientConsumption,
        primaryConsumption,
        primaryInventoryItem,
        modifierBonuses,
        abilityMod,
        profBonus,
        hasTools,
        partyMemberId,
        onRolled,
      } = params;

      // 1. Roll: disadvantage if no physical tool, beside whatever the crafter's conditions and features say.
      const toolMode = hasTools ? null : "disadvantage";
      const modSum = modifierBonuses.reduce((a, b) => a + b, 0);
      const base = abilityMod + profBonus + modSum;
      const crafter = (party.value ?? []).find((m) => m.id === partyMemberId);
      let rollArgs: RollArgs;
      if (crafter) {
        // The crafter's grants are read now, one member's, and the roll waits for them rather than score on half of them.
        rollArgs = await withRolls(crafter, async (rolls) => rolls.args(rolls.toolCheck(params.ability, profBonus > 0), base, toolMode));
      } else {
        // A crafter the party list does not hold has no conditions or features to judge: the tool is the only source.
        rollArgs = { modifier: base, modes: toolMode === null ? [] : [toolMode], reasons: [], offers: [], bonusDice: [], floor: null };
      }
      const rollResult = await promptRoll({
        counts: { 20: 1 },
        label: `Crafting Check (DC ${recipe.dc})`,
        silent: true,
        ...rollArgs,
      });
      if (!rollResult) throw new Error("Roll cancelled");
      onRolled?.();
      const kept = rollResult.breakdown.find((d) => !d.dropped)!;
      const dropped = rollResult.breakdown.find((d) => d.dropped);
      const roll = kept.val;
      const roll2 = dropped?.val;

      const total = rollResult.total;
      const diff = total - recipe.dc;

      // Ruin on a natural 1 (auto-fail regardless of modifiers — matches the
      // "Critical Failure" label) OR when the total misses the DC by 5+. `roll`
      // is the kept d20 (post advantage/disadvantage), so nat-1 is the natural roll.
      const outcome =
        roll === 1 ? "ruin"
          : diff >= 0 ? "success"
            : diff <= -5 ? "ruin"
              : "fail";

      // What each outcome does (maintainer's rules, 24 and 26 Oct 2026): a success spends every
      // ingredient, a critical failure only the primary one (returned ruined), a plain failure
      // spends nothing and drops the primary one quality step.
      // A failure degrades the primary ingredient one step (craft_apply splits the stack when only
      // part of it is used). With nothing consumed there is no primary and nothing to write.
      const primaryTake = primaryInventoryItem ? primaryConsumption.find((c) => c.id === primaryInventoryItem.id) : undefined;
      if (outcome === "fail" && !(primaryInventoryItem && primaryTake)) {
        return { roll, roll2, total, diff, outcome, hasDisadvantage: !hasTools };
      }

      // Consume ingredients AND create the output/ruined item in one
      // atomic RPC (craft_apply) — see migration 20260613000002. Previously
      // these were two separate requests; a failure between them destroyed the
      // ingredients with nothing created.
      const fine = isFineResult(outcome, diff);
      const successRows =
        outcome === "success"
          ? outputs.map((output) => {
              const ref = inventoryItemRef(output);
              return {
                campaign_id: recipe.campaign_id,
                item_id: output.item_id,
                library_item_id: output.library_item_id,
                base_library_item_id: output.base_library_item_id,
                name: ref ? (outputItemNames[ref] ?? "") : "",
                quantity: output.quantity,
                carried_by: partyMemberId,
                // Standard is the column default, so only Fine is sent.
                ...(fine ? { quality: "fine" } : {}),
              };
            })
          : [];
      // `primaryInventoryItem` guards the ruin as well as the outcome: with
      // nothing consumed there is nothing to ruin, so a failed attempt on a
      // material-free recipe costs the time and leaves no wreckage.
      const ruinedRow =
        outcome === "ruin" && primaryInventoryItem
          ? {
              campaign_id: primaryInventoryItem.campaign_id,
              item_id: primaryInventoryItem.item_id,
              library_item_id: primaryInventoryItem.library_item_id,
              base_library_item_id: primaryInventoryItem.base_library_item_id,
              name: primaryInventoryItem.name,
              carried_by: primaryInventoryItem.carried_by,
            }
          : null;

      const { error } = await supabase.rpc("craft_apply", {
        p_ingredients: outcome === "success" ? ingredientConsumption : outcome === "ruin" ? primaryConsumption : null,
        p_outcome: outcome,
        p_success_rows: successRows,
        p_ruined_row: ruinedRow,
        p_degrade: outcome === "fail" && primaryInventoryItem && primaryTake ? { id: primaryInventoryItem.id, qty: primaryTake.qty } : null,
      });
      if (error) throw error;

      return { roll, roll2, total, diff, outcome, hasDisadvantage: !hasTools };
    },
    // Returned, so the mutation resolves only once the inventory has been re-read: the bench
    // offers Try again straight after a critical failure, and an attempt planned against the
    // pre-craft rows would spend a stack that is already gone.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["party-inventory"] }),
    // No onError toast here: useCraftAttempt already surfaces failures inline
    // via attemptError. A toast would be redundant double-feedback.
  });
}


// ── Starter recipe import ────────────────────────────────────────────────────

/** A starter-recipe output row, resolved against exactly one of the vault or
 *  the shared library — see {@link buildStarterRecipeChildRows}. */
type OutputRow = { recipe_id: string; item_id: string | null; library_item_id: string | null; base_library_item_id: string | null; quantity: number; position: number };

/**
 * Correlates each starter-recipe definition with its freshly-inserted recipe
 * id by array position (see useImportStarterRecipes: a single bulk
 * `insert(...).select()` preserves input row order) rather than by name —
 * starter recipe names aren't guaranteed unique, and a name→id Map would
 * silently mis-map the moment two ever collided — then flattens the
 * ingredients/outputs/modifiers into the three batched insert payloads.
 * Exported for testing.
 */
export function buildStarterRecipeChildRows(
  defs: StarterRecipeDef[],
  recipeIds: string[],
  outputItemIdByName: Map<string, string>,
  /** Shared `library_items` fallback (#819) — a starter-recipe output whose
   *  name isn't in the caller's vault (e.g. never auto-created there, or the
   *  name exists only as grimoire-bundled library content, as
   *  "Leather Armour" does for "Stitch Leather Armour") resolves here instead
   *  of being dropped. Vault takes priority when both would match, so an
   *  account that already owns an item by that name keeps behaving exactly as
   *  before. Optional/defaulted so existing callers are unaffected. */
  libraryItemIdByName: Map<string, string> = new Map(),
): {
  ingredientRows: { recipe_id: string; item_id: null; tags: string[]; quantity: number; position: number }[];
  outputRows: OutputRow[];
  modifierRows: { recipe_id: string; description: string; bonus: number }[];
} {
  const ingredientRows = defs.flatMap((def, i) =>
    def.ingredients.map((ing, position) => ({
      recipe_id: recipeIds[i], item_id: null, tags: ing.tags, quantity: ing.quantity, position,
    })),
  );
  const outputRows = defs.flatMap((def, i) =>
    def.outputs
      .flatMap((o): Omit<OutputRow, "position">[] => {
        const vaultId = outputItemIdByName.get(o.name);
        if (vaultId) return [{ recipe_id: recipeIds[i], item_id: vaultId, library_item_id: null, base_library_item_id: null, quantity: o.quantity }];
        const libraryId = libraryItemIdByName.get(o.name);
        if (libraryId) return [{ recipe_id: recipeIds[i], item_id: null, library_item_id: libraryId, base_library_item_id: null, quantity: o.quantity }];
        return [];
      })
      // Numbered after the drop, so the first output that resolved is the primary.
      .map((row, position) => ({ ...row, position })),
  );
  const modifierRows = defs.flatMap((def, i) =>
    (def.modifiers ?? []).map((m) => ({ recipe_id: recipeIds[i], description: m.description, bonus: m.bonus })),
  );
  return { ingredientRows, outputRows, modifierRows };
}

/**
 * The three child-table writers + the rollback delete, injected so
 * seedRecipeChildren's rollback logic can be unit-tested without a supabase
 * double — see useImportStarterRecipes for the real (supabase-backed) ones.
 * PromiseLike (not Promise) because supabase-js's query builders are
 * thenables, not full Promise objects.
 */
export interface RecipeChildWriters {
  insertIngredients: (rows: { recipe_id: string; item_id: null; tags: string[]; quantity: number; position: number }[]) => PromiseLike<{ error: unknown }>;
  insertOutputs: (rows: OutputRow[]) => PromiseLike<{ error: unknown }>;
  insertModifiers: (rows: { recipe_id: string; description: string; bonus: number }[]) => PromiseLike<{ error: unknown }>;
  deleteRecipes: (ids: string[]) => PromiseLike<unknown>;
}

/**
 * Seeds the ingredients/outputs/modifiers for a batch of already-bulk-
 * inserted starter recipes. The recipe rows exist but aren't usable until
 * this completes — if any child-row batch fails, this rolls the whole import
 * back (deletes exactly the ids this call was given — never a pre-existing
 * recipe) instead of leaving N empty, un-completable recipe shells behind (a
 * retry would then skip re-importing them via the existingNames filter,
 * without ever seeding them). The three child tables all FK recipe_id ON
 * DELETE CASCADE, so deleting just the recipes also cleans up any child rows
 * an earlier, now-failed batch did manage to write. Exported for testing.
 */
export async function seedRecipeChildren(
  toImport: StarterRecipeDef[],
  recipeIds: string[],
  outputItemIdByName: Map<string, string>,
  writers: RecipeChildWriters,
  /** See {@link buildStarterRecipeChildRows} — optional/defaulted so existing
   *  callers are unaffected. Appended after `writers` rather than inserted
   *  before it so every pre-#819 call site keeps compiling unchanged. */
  libraryItemIdByName: Map<string, string> = new Map(),
): Promise<void> {
  try {
    if (recipeIds.length !== toImport.length) {
      throw new Error("Starter recipe import: recipe insert count mismatch");
    }

    const { ingredientRows, outputRows, modifierRows } =
      buildStarterRecipeChildRows(toImport, recipeIds, outputItemIdByName, libraryItemIdByName);

    if (ingredientRows.length > 0) {
      const { error } = await writers.insertIngredients(ingredientRows);
      if (error) throw error;
    }
    if (outputRows.length > 0) {
      const { error } = await writers.insertOutputs(outputRows);
      if (error) throw error;
    }
    if (modifierRows.length > 0) {
      const { error } = await writers.insertModifiers(modifierRows);
      if (error) throw error;
    }
  } catch (childErr) {
    if (recipeIds.length > 0) {
      try {
        await writers.deleteRecipes(recipeIds);
      } catch {
        // Best-effort cleanup — its own failure must not replace the real
        // error being (re)thrown below.
      }
    }
    throw childErr;
  }
}

/** Returns the number of recipes inserted (skips ones that already exist by name). */
export function useImportStarterRecipes() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();

  return useMutation({
    mutationFn: async (): Promise<number> => {
      // The starter recipes name 5e SRD items, so they only resolve in a campaign
      // with an edition. No fallback to 2014 (#934): a Generic campaign is refused.
      const edition = gameSystemEdition(campaign.activeGameSystem);
      if (!edition) throw new Error("Starter recipes use D&D 5e items, and this campaign plays no rules system.");
      const { STARTER_RECIPES } = await import("@/data/starterRecipes");
      const { GEAR } = await import("@/data/gear");
      const { PROVISIONS } = await import("@/data/provisions");
      // Ammunition belongs here too: "Whittle Arrow Shafts" and "Carve Crossbow
      // Bolts" output "Arrows (20)" / "Crossbow Bolts (20)", which live in
      // ammunition.ts and in neither of the two lists above. Without it those
      // names resolve to nothing, `buildStarterRecipeChildRows` drops the output
      // row, and the recipe imports cleanly but crafts into thin air.
      const { AMMUNITION } = await import("@/data/ammunition");
      const user = getCurrentUser();
      const campaignId = campaign.activeCampaignId!;

      // 1. Ensure all output items exist in the vault OR the shared library
      // (insert only the ones resolvable by neither). A name the vault
      // already owns keeps resolving there unchanged; a name that's only
      // ever existed as grimoire-bundled library content (#819, e.g.
      // "Leather Barding") references that instead of minting a redundant
      // personal copy.
      //
      // An output the SRD defines for this campaign's edition resolves to that
      // SRD row before anything else (#957). A vault copy by the same name is
      // almost always an old clone of the Workshop's thinner bundled copy (a
      // Shortbow with no range), which is exactly what crafting must stop
      // producing.
      const allOutputNames = [...new Set(STARTER_RECIPES.flatMap((r) => r.outputs.map((o) => o.name)))];
      const srdCandidates = allOutputNames.flatMap((name) => {
        const id = WORKSHOP_LIBRARY_EQUIVALENTS[name]?.[edition];
        return id ? [[name, id] as const] : [];
      });
      // The table is static; the rows are not. A stack where the SRD was never
      // imported has none of them, and an output pointing at an absent row fails
      // the foreign key and takes the whole import down with it. Only an id that
      // is really there takes the name out of the ordinary lookup below.
      const presentSrdIds = new Set<string>();
      if (srdCandidates.length > 0) {
        const { data: srdRows, error: srdError } = await supabase
          .from("library_items")
          .select("id")
          .in("id", srdCandidates.map(([, id]) => id));
        if (srdError) throw srdError;
        for (const row of srdRows ?? []) presentSrdIds.add(row.id);
      }
      const srdByName = new Map(srdCandidates.filter(([, id]) => presentSrdIds.has(id)));
      const outputNames = allOutputNames.filter((name) => !srdByName.has(name));
      const [{ data: existingItems, error: vaultError }, { data: libraryItems, error: libraryError }] = await Promise.all([
        supabase
          .from("items")
          .select("id, name")
          // Co-DM (#590): the campaign's items whoever authored them, plus the
          // caller's and the owner's library, so a co-DM does not mint a second copy.
          .or(campaignScopeFilter(campaignId, user!.id, campaign.activeCampaign?.user_id ?? null))
          .in("name", outputNames),
        supabase
          .from("library_items")
          .select("id, name")
          .in("name", outputNames)
          .or(`ruleset.is.null,ruleset.eq.${edition}`),
      ]);
      if (vaultError) throw vaultError;
      if (libraryError) throw libraryError;
      const existingByName = new Map((existingItems ?? []).map((i: { id: string; name: string }) => [i.name, i.id]));
      const libraryByName = new Map([
        ...(libraryItems ?? []).map((i: { id: string; name: string }) => [i.name, i.id] as const),
        ...srdByName,
      ]);

      const missing = outputNames.filter((n) => !existingByName.has(n) && !libraryByName.has(n));
      if (missing.length > 0) {
        const toInsert = [...GEAR, ...PROVISIONS, ...AMMUNITION]
          .filter((g) => missing.includes(g.name))
          .map((g) => ({ curse_description: null, ...g, user_id: user!.id }));
        if (toInsert.length > 0) {
          const { data: inserted, error } = await supabase
            .from("items")
            .insert(toInsert)
            .select("id, name");
          if (error) throw error;
          (inserted ?? []).forEach((i: { id: string; name: string }) => {
            existingByName.set(i.name, i.id);
          });
          // These are real vault items and must be embedded like any other
          // (#838) — a bulk insert bypasses useCreateItem, which is where the
          // embed-on-write hook normally lives, so it has to be called here.
          // The burst is bounded by construction: only names that resolve to
          // neither the vault nor library_items reach this branch, which is a
          // handful of the 162 starter outputs rather than all of them. One
          // batched request for the lot (#972).
          queueEmbeddingsInBackground("item", (inserted ?? []).map((i: { id: string }) => i.id));
        }
      }

      // 2. Skip recipes that already exist (by name + campaign)
      const { data: existingRecipes, error: existingRecipesError } = await supabase
        .from("crafting_recipes")
        .select("name")
        .eq("campaign_id", campaignId);
      if (existingRecipesError) throw existingRecipesError;
      const existingNames = new Set((existingRecipes ?? []).map((r: { name: string }) => r.name));

      const toImport = STARTER_RECIPES.filter((r) => !existingNames.has(r.name));
      if (toImport.length === 0) return 0;

      // 3. Bulk-insert the recipes, then the ingredients/outputs/modifiers in
      // three more batched inserts (buildStarterRecipeChildRows correlates
      // each child row back to its recipe by position — see that function's
      // doc comment for why not by name).
      const { data: inserted, error: rErr } = await supabase
        .from("crafting_recipes")
        .insert(toImport.map((def) => ({
          user_id: user!.id,
          campaign_id: campaignId,
          name: def.name,
          description: def.description,
          discipline: def.discipline,
          dc: def.dc,
          crafting_time: def.crafting_time,
          crafting_time_unit: def.crafting_time_unit,
          requires_proficiency: def.requires_proficiency,
          requires_tools: def.requires_tools,
          discoverable: false,
          ...nobodyAudience(),
        })))
        .select("id, name");
      if (rErr) throw rErr;
      const insertedRecipes = (inserted ?? []) as { id: string; name: string }[];
      const recipeIds = insertedRecipes.map((r) => r.id);

      await seedRecipeChildren(toImport, recipeIds, existingByName, {
        insertIngredients: (rows) => supabase.from("crafting_recipe_ingredients").insert(rows),
        insertOutputs: (rows) => supabase.from("crafting_recipe_outputs").insert(rows),
        insertModifiers: (rows) => supabase.from("crafting_recipe_modifiers").insert(rows),
        deleteRecipes: (ids) => supabase.from("crafting_recipes").delete().in("id", ids),
      }, libraryByName);

      return toImport.length;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [RECIPES_KEY] });
    },
  });
}
