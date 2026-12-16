<template>
  <AskAdvisorShell
    advisor="spell-level"
    title="Spell level"
    :headline="headline"
    :working="result.factors"
    :apply-label="bound ? `Apply to spell (level ${level})` : null"
    :apply-disabled="!result.estimated"
    @apply="applyToSpell"
  >
    <template #answer>
      <!-- Reference spells for non-damage types: what the books hold at this level. -->
      <div v-if="adv.effectType !== 'damage' && adv.effectType !== 'healing' && refSpells" class="mt-1 flex flex-col gap-0.5 border-t border-gold-500/30 pt-2" data-testid="advisor-spell-refs">
        <span class="text-eyebrow text-muted-foreground">Spells from your books at this level</span>
        <p v-if="adv.effectType === 'control' && refSpells?.control" class="text-caption text-muted-foreground">Control: {{ refSpells.control }}</p>
        <p v-if="adv.effectType === 'buff' && refSpells?.buff" class="text-caption text-muted-foreground">Buff: {{ refSpells.buff }}</p>
        <p v-if="adv.effectType === 'utility' && refSpells?.utility" class="text-caption text-muted-foreground">Utility: {{ refSpells.utility }}</p>
      </div>
    </template>

    <AdvisorSpellLevelFields v-model:school="school" :adv="adv" />

    <!-- On /spells/new the card opens by itself; this hands the page back. -->
    <AppButton v-if="bound" variant="ghost" size="inline" class="self-start" label="Skip, I'll fill it in manually" data-testid="advisor-spell-skip" @click="ui.closePanel()" />
  </AskAdvisorShell>
</template>

<script setup lang="ts">
/**
 * The Spell level advisor as a Familiar card (#1449 round 5, design frame 05). It replaced the editor's fold-out panel and
 * the new-spell wizard modal: the same questions and the same maths (`adviseLevelRange`), now beside the form. It starts
 * from what the open spell says (`advisorFieldsFromSpell`, read once when the card opens); Apply writes the level, the
 * school and the mechanics it asked about back into the open form (`advisorFormWrites`), nothing is saved.
 */
import { computed, reactive, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AskAdvisorShell from "@/components/ask/AskAdvisorShell.vue";
import AdvisorSpellLevelFields from "./AdvisorSpellLevelFields.vue";
import { useAdvisorTarget } from "@/ai/ask/useAdvisorTarget";
import { advisorMeta } from "@/lib/ask/askAdvisor";
import { advisorLevelOf, type SpellLevelContext, type SpellLevelResult } from "@/lib/spells/advisorApply";
import { adviseLevelRange, REFERENCE_SPELLS } from "@/lib/spells/spellAdvisor";
import type { AdvisorInputs } from "@/lib/spells/spellAdvisor";
import { useAskUiStore } from "@/stores/ui/ask";
import type { AskItem } from "@/composables/ask/askItems";
import type { SpellSchool } from "@/types/spell.types";

const props = defineProps<{ item: Extract<AskItem, { kind: "advisor" }> }>();

const ui = useAskUiStore();
const { bound, start, apply } = useAdvisorTarget<SpellLevelResult, SpellLevelContext>(advisorMeta("spell-level").fillerId, () => props.item.target);

const started = start();
const school = ref<SpellSchool>(started?.school ?? "evocation");
const adv = reactive<Required<AdvisorInputs>>({
  effectType: "damage",
  effectIntensity: "moderate",
  damageDice: "",
  targetingMode: "single",
  saveType: "save_for_half",
  durationTier: "instantaneous",
  requiresConcentration: false,
  hasSecondaryEffect: false,
  isRitual: false,
  repeatSave: false,
  endsWhenHarmed: false,
  limitedKinds: false,
  canBreakFree: false,
  ...started?.fields,
});

const result = computed(() => adviseLevelRange(adv));
const level = computed(() => advisorLevelOf(result.value));
const refSpells = computed(() => REFERENCE_SPELLS[level.value] ?? null);

// "Level 0 to 1 · cantrip fits": the range, then the level Apply would write.
const headline = computed(() => {
  if (!result.value.estimated) return "No estimate yet";
  const { suggestedMin: min, suggestedMax: max } = result.value;
  const range = min === max ? `Level ${min}` : `Level ${min} to ${max}`;
  return `${range} · ${level.value === 0 ? "cantrip" : `level ${level.value}`} fits`;
});

function applyToSpell() {
  // Nothing weighed yet (no dice): applying would set a level on the strength of nothing.
  if (!result.value.estimated) return;
  apply({ level: level.value, school: school.value, inputs: { ...adv } });
}
</script>
