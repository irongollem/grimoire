<template>
  <AppModal :open="gap !== null" size="md" @close="emit('close')">
    <ModalHeader
      v-if="gap"
      :title="`Choose your ${gap.due.choice.label}`"
      :subtitle="`${gap.className} ${gap.classLevel}`"
      closeable
      @close="emit('close')"
    />
    <div v-if="gap" class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
      <ChoicePicker :due="gap.due" :context="context(gap)" :model-value="value" @update:model-value="value = $event" />
    </div>
    <div class="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3">
      <AppButton variant="ghost" size="sm" label="Cancel" :disabled="saving" @click="emit('close')" />
      <AppButton
        variant="tinted"
        tone="primary"
        size="sm"
        label="Save choice"
        :disabled="!complete"
        :loading="saving"
        @click="save"
      />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import { useOptionSetRows } from "@/composables/rules/useFeatures";
import type { OptionContext } from "@/rules/features/levelUpChoices";
import type { RulesetKey } from "@/types/ruleset.types";
import ChoicePicker from "./ChoicePicker.vue";
import { emptyChoiceValue, entryComplete, initialChoiceValue, type ChoiceValue } from "./choiceValue";
import type { ChoiceGap } from "./choiceGaps";

/**
 * The level-up wizard's picker for one choice the character is owed but never made (#1391), opened from the Features tab.
 * Only the picks that live in `class_choices` alone are offered (`isStoredOnlyPick`), so the picker needs no spell, feat or
 * ability data: the context below carries what the option lists read and nothing else.
 */
const { gap, ruleset, saving = false } = defineProps<{
  gap: ChoiceGap | null;
  ruleset: RulesetKey;
  saving?: boolean;
}>();

// Read only when the open choice is an infusion pick; every other stored-only pick needs no rows.
const { data: infusions } = useOptionSetRows("artificer_infusion", {
  enabled: () => gap !== null && gap.due.choice.pick.kind === "option" && gap.due.choice.pick.set === "artificer_infusion",
});

const emit = defineEmits<{ close: []; save: [key: string, picks: string[]] }>();

const value = ref<ChoiceValue>(gap === null ? emptyChoiceValue() : initialChoiceValue(gap.due));
// A fresh pick for each choice opened.
watch(
  () => gap,
  (next) => {
    if (next !== null) value.value = initialChoiceValue(next.due);
  },
);

function context(g: ChoiceGap): Omit<OptionContext, "existing"> {
  return {
    ruleset,
    className: g.className,
    classLevel: g.classLevel,
    characterLevel: g.classLevel,
    abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    skills: {},
    canCastSpells: false,
    armorProficiencies: new Set(),
    hasFightingStyleFeature: true,
    takenFeatIds: [],
    feats: [],
    metamagic: [],
    wildShapeForms: [],
    masteryWeapons: [],
    infusions: infusions.value === undefined ? [] : infusions.value.map((r) => ({ id: r.feature.id, name: r.feature.name, min_level: r.min_level })),
    spells: [],
    spellListVariant: null,
  };
}

const complete = computed(() => gap !== null && entryComplete(gap.due, value.value, context(gap), new Map()));

function save() {
  if (gap === null || !complete.value) return;
  emit("save", gap.due.choice.key, value.value.picks);
}
</script>
