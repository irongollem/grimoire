<template>
  <!-- "Roll with": the advantage/disadvantage choice, in plain sight. It applies
       to the next d20 roll anywhere on the sheet and then returns to Normal; a
       condition that imposes disadvantage is already in every affected roll,
       and the sentence beneath says so in words. -->
  <div class="space-y-2" :class="flat ? undefined : 'rounded-lg border border-border bg-card px-3 py-2.5'">
    <div class="flex flex-wrap items-center gap-y-1.5" :class="flat ? 'gap-x-2' : 'gap-x-3'">
      <span class="text-label text-muted-foreground">Roll with</span>
      <SegmentedControl
        :model-value="nextRollMode"
        :options="MODE_OPTIONS"
        variant="subtle"
        :size="flat ? 'sm' : 'md'"
        :block="!flat && isPhone"
        :class="flat ? '[&_button]:px-1.5!' : 'max-sm:w-full'"
        @update:model-value="setNextRollMode"
      />
    </div>
    <p v-if="note" class="text-caption text-ink-caution leading-snug">{{ note }}</p>
    <p v-for="ruling in rulings" :key="ruling.id" class="text-caption text-muted-foreground leading-snug">{{ rulingNote(ruling) }}</p>
    <p v-if="cancelsOut" class="text-caption text-muted-foreground leading-snug">They cancel out: those rolls will be normal.</p>
    <div v-if="showHint" class="flex items-start justify-between gap-2">
      <p class="text-caption text-muted-foreground leading-snug">Tip: press and hold any roll to pick advantage.</p>
      <AppButton variant="link" size="inline-caption" class="shrink-0 max-md:min-h-11 pointer-coarse:min-h-11" label="Got it" @click="dismissHint" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { useBelow } from "@/composables/useBreakpoint";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import {
  markRollModeHintSeen,
  nextRollMode,
  rollModeHintSeen,
  setNextRollMode,
} from "@/composables/dice/useNextRollMode";
import { rulingNote, type DmRuling } from "@/rules/dmRulings";
import { disadvantageNote, imposesDisadvantage, modesCancelOut, type DisadvantageTarget } from "@/rules/rollModeNotes";
import type { D20Creature } from "@/rules/d20";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";

const { creature, shown, rulings = [], flat = false } = defineProps<{
  /** The character with its features, so a feature that imposes disadvantage is named beside the conditions. */
  creature: D20Creature;
  /** The kinds of roll this surface makes, so the sentence names only what applies here. */
  shown: readonly DisadvantageTarget[];
  /** What the DM has ruled on this character: each is named under the conditions, and counts toward cancelling out. */
  rulings?: readonly DmRuling[];
  /** The compact row on a card of its own surface (the Hearth's Vitals): no frame, one line, and no tip. */
  flat?: boolean;
}>();

const MODE_OPTIONS = [
  { value: "normal", label: "Normal" },
  { value: "advantage", label: "Advantage" },
  { value: "disadvantage", label: "Disadvantage" },
] as const satisfies ReadonlyArray<{ value: RollMode; label: string }>;

const isPhone = useBelow("sm");
const { ruleset } = useTableRuleset();
const note = computed(() => disadvantageNote(creature, ruleset.value, shown));
const cancelsOut = computed(() =>
  modesCancelOut([
    nextRollMode.value,
    ...rulings.map((r) => r.mode),
    imposesDisadvantage(creature, ruleset.value, shown) ? "disadvantage" : null,
  ]),
);

const showHint = ref(!flat && !rollModeHintSeen());
function dismissHint() {
  markRollModeHintSeen();
  showHint.value = false;
}
</script>
