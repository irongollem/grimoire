import { until } from "@vueuse/core";
import { generateEntityText } from "./entityTextGeneration";
import { useSpellIndex } from "@/composables/spells/useSpellIndex";
import { resolveAiSpellcasting, unmatchedSpellsAbility } from "@/rules/statBlock/spellcastingByName";
import type { SpellIndexEntry } from "@/types/spell.types";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import type { MonsterAiResult, MonsterAiGenerated } from "./types";
import {
  createAiGenerationState,
  startAiQuotes,
  stopAiQuotes,
} from "./aiGenerationState";
import { registerAiGenerator, isAnyAiGenerating } from "./aiGeneratorRegistry";
import { captureFailureMessage, captureImageGenerationContext, generateImage } from "./useImageGeneration";

export interface MonsterGenerationOptions {
  challenge_rating?: string;
  monster_type?: string;
  size?: string;
  generateImage?: boolean;
}

// ── Module-level singleton state ────────────────────────────────────────────
const _state = createAiGenerationState();

registerAiGenerator({
  ..._state,
  label: "Monster",
  entityRoute: (id) => `/monsters/${id}`,
  // The generator is a card in the Familiar now: the badge brings the DM back to it.
});

// ────────────────────────────────────────────────────────────────────────────

export function useMonsterGeneration() {
  const { ruleset } = useTableRuleset();
  const spellIndex = useSpellIndex();

  /**
   * The index the editor's spell picker reads, once it has loaded: resolving against a list that is still loading
   * would turn every spell into "not in your library". A failed load yields an empty list, so the names are all
   * reported as unmatched rather than the generation failing.
   */
  async function loadedSpellIndex(): Promise<readonly SpellIndexEntry[]> {
    await until(spellIndex.isLoading).toBe(false);
    return spellIndex.data.value ?? [];
  }

  async function generate(
    userPrompt: string,
    options?: MonsterGenerationOptions,
  ): Promise<MonsterAiGenerated | null> {
    if (isAnyAiGenerating.value) return null;
    _state.isGenerating.value = true;
    _state.error.value = null;
    startAiQuotes();

    let imageContext: Awaited<ReturnType<typeof captureImageGenerationContext>>;
    try {
      imageContext = await captureImageGenerationContext();
    } catch (e) {
      _state.error.value = captureFailureMessage(e);
      _state.isGenerating.value = false;
      stopAiQuotes();
      return null;
    }

    try {
      const constraints: string[] = [];
      if (options?.challenge_rating) constraints.push(`Challenge Rating: ${options.challenge_rating}`);
      if (options?.monster_type) constraints.push(`Type: ${options.monster_type}`);
      if (options?.size) constraints.push(`Size: ${options.size}`);

      const result = await generateEntityText<MonsterAiResult>({
        generator: "monster",
        campaignId: imageContext.campaignId,
        prompt: userPrompt,
        constraints,
      });

      // 2014 monster stat blocks never carry an initiative bonus — only 2024
      // separates initiative from the DEX modifier this way (#564).
      if (ruleset.value !== "2024") {
        delete result.stat_block.initiative_bonus;
      }

      // Honour explicit user overrides
      if (options?.challenge_rating) result.stat_block.challenge_rating = options.challenge_rating;

      // The system prompt asks for challenge_rating as the first key of the
      // stat block, and the model normally obliges — but "normally" is not
      // "always", and one slip produced a row whose CR key was simply absent.
      // The type says `string`, so nothing downstream expected that, and the
      // bestiary list threw on every render once infinite scroll reached it,
      // blanking the whole catalogue.
      //
      // Normalised to absent rather than invented: we genuinely do not know
      // the rating, and a plausible number is the one answer a DM cannot spot
      // as wrong. The display layer renders an absent rating as "CR ???" in a
      // neutral swatch (lib/monsterDisplay), and generation lands the DM on
      // the monster's own page, where the field is right there to fill in.
      const generatedCr = result.stat_block.challenge_rating;
      if (typeof generatedCr !== "string" || generatedCr.trim() === "") {
        delete (result.stat_block as { challenge_rating?: string }).challenge_rating;
      }
      if (options?.monster_type) result.monster_type = options.monster_type as MonsterAiResult["monster_type"];
      if (options?.size) result.size = options.size as MonsterAiResult["size"];

      // Before the art, which costs credits: nothing below waits on the index.
      // The model names spells; the client turns the names into the ids the Spellcasting section stores (#1285).
      const { spellcasting, unmatched } = resolveAiSpellcasting(result.stat_block.spellcasting, await loadedSpellIndex());

      // ── 2. Generate art (unless opted out) ───────────────────────────
      const wantImage = options?.generateImage !== false;
      let image_url: string | null = null;

      if (wantImage) {
        startAiQuotes("image");
        try {
          image_url = await generateImage({
            ...imageContext,
            purpose: "monster",
            subject: result.image_prompt,
          });
        } catch {
          // non-fatal
        }
      }

      const { spellcasting: _byName, ...statBlock } = result.stat_block;
      const left = unmatchedSpellsAbility(unmatched);
      return {
        ...result,
        stat_block: {
          ...statBlock,
          ...(left ? { special_abilities: [...(statBlock.special_abilities ?? []), left] } : {}),
          ...(spellcasting ? { spellcasting } : {}),
        },
        image_url,
      };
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
