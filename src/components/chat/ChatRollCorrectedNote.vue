<template>
  <div class="mt-1 flex flex-col gap-0.5" data-testid="roll-corrected">
    <span class="w-fit rounded border border-tone-caution/40 bg-tone-caution/10 px-1.5 py-0.5 text-eyebrow text-ink-caution">
      Corrected by the DM
    </span>
    <p class="text-caption text-muted-foreground" data-testid="roll-corrected-line">{{ line }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { activeDiceRules } from "@/systems/registry";
import type { RollMetadata } from "@/types/chat.types";

const { roll, correction } = defineProps<{ roll: RollMetadata; correction: NonNullable<RollMetadata["correction"]> }>();

/** How the options combined, then what the card said before ("Advantage and disadvantage cancel: the first die stands. Was 12."). */
const line = computed(() => {
  const explained = roll.thrown ? activeDiceRules().explain(roll.thrown.modes) : "";
  return [explained, `Was ${correction.was.total}.`].filter((part) => part !== "").join(" ");
});
</script>
