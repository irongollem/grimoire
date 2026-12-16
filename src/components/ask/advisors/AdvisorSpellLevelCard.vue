<template>
  <AskAdvisorShell
    advisor="spell-level"
    title="Spell level"
    :headline="headline"
    :working="result.factors"
    :apply-label="bound ? (result.estimated ? `Apply to spell (level ${level})` : 'Apply to spell') : null"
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
import { computed, reactive, ref, watch } from "vue";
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

// What a spell form that says nothing starts the card on (the card's own start, not the form's).
const DEFAULTS: Required<AdvisorInputs> = {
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
};
type Read = { school: SpellSchool; inputs: Required<AdvisorInputs> };
const readForm = (): Read | null => {
  const form = start();
  return form === undefined ? null : { school: form.school, inputs: { ...DEFAULTS, ...form.fields } };
};

const started = readForm();
const school = ref<SpellSchool>(started?.school ?? "evocation");
const adv = reactive<Required<AdvisorInputs>>({ ...(started?.inputs ?? DEFAULTS) });
// What the card last read from the form, per field. Apply writes only what the card has moved off this, and a re-read
// replaces only the fields the form itself changed, so neither a stale card nor a card edit is written over the other.
let lastRead: Read = { school: school.value, inputs: { ...adv } };

// The card mirrors the form: when the DM edits it, or the AI fills it, while the card is open, the card follows.
watch(readForm, (read) => {
  if (read === null) return;
  if (read.school !== lastRead.school) school.value = read.school;
  for (const key of Object.keys(DEFAULTS) as Array<keyof AdvisorInputs>) {
    if (read.inputs[key] !== lastRead.inputs[key]) (adv as Record<string, unknown>)[key] = read.inputs[key];
  }
  lastRead = read;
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
  const changed: SpellLevelResult["changed"] = [
    ...(school.value !== lastRead.school ? (["school"] as const) : []),
    ...(Object.keys(DEFAULTS) as Array<keyof AdvisorInputs>).filter((k) => adv[k] !== lastRead.inputs[k]),
  ];
  apply({ level: level.value, school: school.value, inputs: { ...adv }, changed });
  // The form now holds what Apply wrote: that is what the card has "read", so the form's change is not mistaken for an edit.
  lastRead = readForm() ?? lastRead;
}
</script>
