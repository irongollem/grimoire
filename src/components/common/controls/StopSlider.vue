<template>
  <div class="w-full">
    <div class="relative flex h-6 items-center">
      <!-- The track and its stops sit under the input, whose own background is off so they show through. -->
      <span class="absolute inset-x-0 h-1 rounded-full bg-border" aria-hidden="true" />
      <span
        v-for="(stop, index) in stops"
        :key="stop.value"
        class="absolute h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-muted-foreground bg-card"
        :style="{ left: centreOf(index) }"
        aria-hidden="true"
      />
      <AppRange
        v-model="position"
        size="lg"
        class="relative bg-transparent"
        :min="0"
        :max="stops.length - 1"
        :disabled="disabled"
        :aria-label="label"
        :aria-valuetext="stops[position]?.label"
      />
    </div>
    <div class="mt-1 grid" :style="{ gridTemplateColumns: `repeat(${stops.length}, minmax(0, 1fr))` }">
      <button
        v-for="(stop, index) in stops"
        :key="stop.value"
        type="button"
        class="text-caption disabled:cursor-not-allowed"
        :class="[
          index === 0 ? 'text-left' : index === stops.length - 1 ? 'text-right' : 'text-center',
          stop.value === model ? 'font-bold text-foreground' : 'text-muted-foreground',
        ]"
        :aria-pressed="stop.value === model"
        :disabled="disabled"
        @click="model = stop.value"
      >
        {{ stop.label }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts" generic="T extends string">
/**
 * A choice between a few ordered stops, drawn as a slider (#1449: how much AI a campaign has). Use it when the
 * options are one scale and each includes the one before; for unrelated options use SegmentedControl.
 *
 * The slider is the native range (arrow keys, Home/End, a spoken value) and each stop's name is a button under it.
 * Made for three or so stops: the names share the width in equal columns.
 */
import { computed } from "vue";
import AppRange from "./AppRange.vue";

const { stops, label, disabled = false } = defineProps<{
  stops: readonly { value: T; label: string }[];
  /** What the slider chooses, for a screen reader. */
  label: string;
  disabled?: boolean;
}>();

const model = defineModel<T>({ required: true });

const position = computed({
  get: () => Math.max(0, stops.findIndex((stop) => stop.value === model.value)),
  set: (index: number) => {
    const stop = stops[index];
    if (stop) model.value = stop.value;
  },
});

/** Where the thumb's centre lands at a stop: the thumb travels its own width less than the track. */
function centreOf(index: number): string {
  const fraction = index / (stops.length - 1);
  return `calc(0.6875rem + ${fraction} * (100% - 1.375rem))`;
}
</script>
