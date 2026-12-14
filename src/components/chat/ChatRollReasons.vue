<template>
  <ul v-if="lines.length > 0" class="m-0 flex list-none flex-col gap-0.5 p-0" data-testid="roll-reasons">
    <li v-for="(line, i) in lines" :key="i" class="text-caption text-muted-foreground">{{ line }}</li>
  </ul>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { NORMAL_ROLL } from "@/lib/dice/diceRules";
import { activeDiceRules } from "@/systems/registry";
import type { RollMetadata } from "@/types/chat.types";

const MAX_LINES = 8;

const { roll } = defineProps<{ roll: RollMetadata }>();

/**
 * Why the d20 rolled the way it did (#1437 t11): the lines stored with the roll, as thrown, then, on a corrected card,
 * the DM's correction as one more line. That line is derived from `correction.applies`, never stored, so undoing the
 * correction needs nothing rewritten.
 */
const lines = computed(() => {
  const thrown = (roll.reasons ?? []).slice(0, MAX_LINES);
  const applied = roll.correction?.applies;
  if (applied === undefined) return thrown;
  const label = applied === NORMAL_ROLL ? "Rolled straight" : (activeDiceRules().options.find((o) => o.key === applied)?.label ?? applied);
  return [...thrown, `${label}: DM's correction`];
});
</script>
