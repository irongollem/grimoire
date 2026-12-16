<template>
  <!-- Read only: the count as one picture, with nothing to tap. -->
  <div v-if="readonly" class="flex flex-wrap items-center gap-1" role="img" :aria-label="`${label}: ${max - used} of ${max} left`">
    <span v-for="pip in max" :key="pip" :class="ringClass(pip)" />
  </div>
  <div v-else class="flex flex-wrap items-center">
    <!--
      Stays native: the visible pip is 1rem, but the tap target has to be
      2.75rem, which no AppButton size gives a ring this small. The hit area is
      the button, the ring is its child.
    -->
    <button
      v-for="pip in max"
      :key="pip"
      type="button"
      class="group grid h-11 w-9 place-items-center rounded-md focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60 pointer-coarse:w-11"
      :aria-label="`${label}: ${pip <= max - used ? 'spend' : 'restore'} ${noun} ${pip}`"
      :disabled="disabled"
      @click="emit('set-used', usedAfterPipTap({ max, used }, pip))"
    >
      <span :class="[ringClass(pip), pip > max - used ? 'group-hover:border-primary/60' : '']" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { usedAfterPipTap } from "@/rules/spellSlotPips";

/**
 * A count of uses as a row of rings, filled while still available: spell slots
 * and a feature's uses. A tap lands on the count pointed at (`usedAfterPipTap`);
 * the caller writes it.
 */
const { label, max, used, noun = "use", disabled = false, readonly = false } = defineProps<{
  /** What is counted, for each pip's accessible name ("1st level", "Second Wind"). */
  label: string;
  max: number;
  used: number;
  /** What one pip is, in that name. */
  noun?: string;
  disabled?: boolean;
  readonly?: boolean;
}>();

const emit = defineEmits<{ "set-used": [used: number] }>();

function ringClass(pip: number): string {
  return `h-4 w-4 rounded-full border-2 transition-colors ${pip <= max - used ? "border-primary bg-primary" : "border-muted-foreground/40"}`;
}
</script>
