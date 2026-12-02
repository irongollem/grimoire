/**
 * "Generate a recipe with AI, look at it, and save it": the steps the recipe panel used to own inline, now the
 * Familiar's recipe card (#1270). The generation is one step (`generateRecipeDraft`, charged) and the save another
 * (`saveRecipe`, free), so the DM sees what will be created before anything is written.
 *
 * A recipe is several writes. The first stage (the output item when the model invented one, then the recipe row)
 * throws, so the card can keep its preview and say why. Once the recipe exists, the second stage (outputs,
 * ingredients, modifiers) never throws: a failure there is `partsFailure`, so nobody is stranded without the recipe
 * and a retry cannot make a second one.
 */
import { itemRefColumns, type ItemRefColumns } from "@/lib/itemRef";
import { deriveWornSlot } from "@/lib/inventory/wornSlot";
import { fetchRefsNamed } from "@/composables/items/useItemsByIds";
import { useCampaignStore } from "@/stores/campaign";
import { useCreateItem } from "@/composables/items/useItems";
import {
  useCreateRecipe,
  useReplaceIngredients,
  useReplaceModifiers,
  useReplaceOutputs,
} from "@/composables/crafting/useCrafting";
import { useRecipeGeneration, type RecipeGenerationOptions } from "@/ai/useRecipeGeneration";
import { toTiptapJson } from "@/ai/useNpcGeneration";
import { isAnyAiGenerating } from "@/ai/aiGeneratorRegistry";
import { isUuid } from "@/lib/library/contentIdentity";
import { nobodyAudience } from "@/lib/reveal";
import {
  resolveRecipeOutput,
  type NamedItem,
  type RecipeAiResult,
  type RecipeOutputResolution,
} from "@/lib/crafting/recipeAi";

export interface RecipeDraft {
  recipe: RecipeAiResult;
  resolution: RecipeOutputResolution;
}

export interface SavedRecipe {
  id: string;
  name: string;
  /** Set when outputs, ingredients or modifiers could not be written; the recipe itself is saved. */
  partsFailure: unknown;
}

export interface RecipeDraftOutcome {
  draft: RecipeDraft | null;
  error: string | null;
}

/**
 * Which item the recipe produces: the one the DM picked, else an item of the campaign or the shared library with
 * the model's output name, else a new item. A campaign item has a uuid id and a library item a text id.
 */
export function resolveRecipeOutputFor(
  recipe: RecipeAiResult,
  items: readonly NamedItem[],
  picked: NamedItem | null,
): RecipeOutputResolution {
  if (picked) {
    return isUuid(picked.id)
      ? { kind: "campaign", item_id: picked.id, name: picked.name }
      : { kind: "library", library_item_id: picked.id, name: picked.name };
  }
  return resolveRecipeOutput(
    recipe.output,
    items.filter((i) => isUuid(i.id)),
    items.filter((i) => !isUuid(i.id)),
  );
}

/** What the recipe makes, as columns: an entry with bases on the one the recipe names, else a random one, which the DM can change. */
async function onSomeBase(itemId: string, named: string): Promise<ItemRefColumns> {
  const refs = await fetchRefsNamed([{ id: itemId, name: named }]);
  return itemRefColumns(refs[0]);
}

export function useGenerateRecipe() {
  const campaign = useCampaignStore();
  const { mutateAsync: createItem } = useCreateItem();
  const { mutateAsync: createRecipe } = useCreateRecipe();
  const { mutateAsync: replaceIngredients } = useReplaceIngredients();
  const { mutateAsync: replaceModifiers } = useReplaceModifiers();
  const { mutateAsync: replaceOutputs } = useReplaceOutputs();
  const generation = useRecipeGeneration();

  /** Throws if the output item or the recipe row cannot be written. */
  async function saveRecipe({ recipe, resolution }: RecipeDraft): Promise<SavedRecipe> {
    let outputRef: ItemRefColumns;
    if (resolution.kind === "create") {
      const created = await createItem({
        name: resolution.draft.name,
        item_type: resolution.draft.item_type,
        subtype: null,
        rarity: resolution.draft.rarity,
        requires_attunement: false,
        attunement_requirements: null,
        weight: null,
        cost: null,
        damage_rolls: null,
        armor: null,
        mechanics: {},
        properties: [],
        charges: null,
        recharge: null,
        spell_ids: [],
        description: resolution.draft.description ? toTiptapJson(resolution.draft.description) : "",
        source: "Grimoire:AI",
        tags: [],
        worn_slot: deriveWornSlot({ name: resolution.draft.name, item_type: resolution.draft.item_type, subtype: null, tags: [] }),
        image_url: null,
        image_focal_point: null,
        curse_description: null,
        is_arcane_focus: false,
        ai_provenance: recipe.ai_provenance ?? null,
        campaign_id: campaign.activeCampaignId ?? null,
      });
      outputRef = itemRefColumns(created.id);
    } else if (resolution.kind === "campaign") {
      outputRef = await onSomeBase(resolution.item_id, recipe.output.name);
    } else {
      outputRef = await onSomeBase(resolution.library_item_id, recipe.output.name);
    }

    const created = await createRecipe({
      name: recipe.name,
      description: recipe.description ? toTiptapJson(recipe.description) : "",
      discipline: recipe.discipline,
      dc: recipe.dc,
      crafting_time: recipe.crafting_time,
      crafting_time_unit: recipe.crafting_time_unit,
      requires_proficiency: recipe.requires_proficiency,
      requires_tools: recipe.requires_tools,
      discoverable: false,
      ...nobodyAudience(),
      // No picture of its own: the card shows the output's art.
      image_url: null,
      image_focal_point: null,
      ai_provenance: recipe.ai_provenance ?? null,
    });
    const recipeId = created.id;

    // The recipe exists from here on: a failed child write is reported, never thrown.
    let partsFailure: unknown = null;
    try {
      await replaceOutputs({
        recipeId,
        outputs: [{ ...outputRef, quantity: recipe.output.quantity }],
      });
      await replaceIngredients({
        recipeId,
        ingredients: recipe.ingredients.map((i) => ({
          item_id: null,
          library_item_id: null,
          base_library_item_id: null,
          tags: i.tags,
          quantity: i.quantity,
        })),
      });
      await replaceModifiers({ recipeId, modifiers: recipe.modifiers });
    } catch (e) {
      partsFailure = e;
    }
    return { id: recipeId, name: recipe.name, partsFailure };
  }

  /**
   * Generates a recipe and decides which item it makes, and saves nothing. `items` is the campaign's item index, which
   * the output is matched against. `output` is the item the DM chose to be made, as the card's "Output item" picker
   * holds it: the model is told its name and the recipe produces that row instead of one it matched or invented.
   */
  async function generateRecipeDraft(
    concept: string,
    options: Omit<RecipeGenerationOptions, "outputName"> & { items: readonly NamedItem[]; output?: NamedItem | null },
  ): Promise<RecipeDraftOutcome> {
    if (isAnyAiGenerating.value) return { draft: null, error: "Another AI generation is already in progress." };
    generation.concept.value = concept;
    generation.clearCompleted();
    const { items, output, ...generationOptions } = options;
    const picked = output ?? null;
    const recipe = await generation.generate(concept, { ...generationOptions, ...(picked ? { outputName: picked.name } : {}) });
    if (!recipe) return { draft: null, error: generation.error.value ?? "Recipe generation failed." };
    return { draft: { recipe, resolution: resolveRecipeOutputFor(recipe, items, picked) }, error: null };
  }

  return { generation, saveRecipe, generateRecipeDraft };
}
