import { until } from "@vueuse/core";
import { generateEntityText } from "./entityTextGeneration";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useAllFeats } from "@/composables/rules/useFeatures";
import { useLibraryItemIndex } from "@/composables/items/useItemIndex";
import {
  createAiGenerationState,
  startAiQuotes,
  stopAiQuotes,
} from "./aiGenerationState";
import { registerAiGenerator, isAnyAiGenerating } from "./aiGeneratorRegistry";
import { captureFailureMessage, captureImageGenerationContext } from "./useImageGeneration";
import { backgroundInsertFromAi, type BackgroundAiResult } from "@/lib/codex/backgroundAi";
import type { BackgroundInsert } from "@/types/background.types";

// ── Module-level singleton state ────────────────────────────────────────────
const _state = createAiGenerationState();

registerAiGenerator({
  ..._state,
  label: "Background",
  entityRoute: (id) => `/backgrounds/${id}`,
  // The generator is a card in the Familiar now: the badge brings the DM back to it.
});

// ────────────────────────────────────────────────────────────────────────────

/** How long the gear catalogue may take to arrive before the generation is failed rather than saved without gear. */
const ITEMS_WAIT_MS = 15_000;

export interface BackgroundGenerationOptions {
  /** A skill label the background should lean on, e.g. "Insight". */
  skill_focus?: string;
}

export function useBackgroundGeneration() {
  const { ruleset } = useTableRuleset();
  const featsQuery = useAllFeats();
  const itemsQuery = useLibraryItemIndex();

  // Resolving against a catalogue that has not arrived would read every gear name as missing and save no grant.
  async function waitForLibraryItems() {
    await until(() => itemsQuery.data.value !== undefined).toBe(true, { timeout: ITEMS_WAIT_MS, throwOnTimeout: true });
    return itemsQuery.data.value ?? [];
  }

  /** Returns a background row ready to insert (edition-shaped), or null on failure. */
  async function generate(
    userPrompt: string,
    options?: BackgroundGenerationOptions,
  ): Promise<BackgroundInsert | null> {
    if (isAnyAiGenerating.value) return null;
    _state.isGenerating.value = true;
    _state.error.value = null;
    startAiQuotes();

    let context: Awaited<ReturnType<typeof captureImageGenerationContext>>;
    try {
      context = await captureImageGenerationContext();
    } catch (e) {
      _state.error.value = captureFailureMessage(e);
      _state.isGenerating.value = false;
      stopAiQuotes();
      return null;
    }

    try {
      const constraints: string[] = [];
      if (options?.skill_focus) constraints.push(`Skill focus: ${options.skill_focus}`);

      const result = await generateEntityText<BackgroundAiResult>({
        generator: "background",
        campaignId: context.campaignId,
        prompt: userPrompt,
        constraints,
      });

      // The origin feat and the starting gear are resolved to rows here, so both must be in hand first.
      const [feats, items] = await Promise.all([
        featsQuery.data.value ?? featsQuery.refetch().then((r) => r.data ?? []),
        itemsQuery.data.value ?? waitForLibraryItems(),
      ]);
      return backgroundInsertFromAi(result, { ruleset: ruleset.value, feats, items });
    } catch (e) {
      _state.error.value = e instanceof Error ? e.message : "Generation failed";
      return null;
    } finally {
      _state.isGenerating.value = false;
      stopAiQuotes();
    }
  }

  return { ..._state, generate };
}
