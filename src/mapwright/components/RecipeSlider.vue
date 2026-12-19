<template>
  <div class="flex flex-col gap-1.5">
    <div class="flex items-baseline justify-between gap-2">
      <label :for="id" class="text-label-lg">{{ label }}</label>
      <span v-if="valueText" class="text-label-lg">{{ valueText(live) }}</span>
    </div>
    <AppRange
      :id="id"
      :model-value="live"
      :min="min"
      :max="max"
      :step="step"
      :disabled="disabled"
      :aria-valuetext="valueText?.(live)"
      @update:model-value="move"
      @commit="$emit('commit', $event)"
    />
    <div class="flex justify-between text-caption text-muted-foreground" aria-hidden="true">
      <span v-for="mark in marks" :key="mark">{{ mark }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
/** One of the recipe's sliders (#1456): shows the value under the thumb at once, and says when it is let go. */
import { ref, useId, watch } from "vue";
import AppRange from "@/components/common/controls/AppRange.vue";

const { value, label, marks, valueText, min = 0, max = 100, step = 5, disabled = false } = defineProps<{
  label: string;
  value: number;
  marks: readonly string[];
  valueText?: (value: number) => string;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}>();

const emit = defineEmits<{ input: [value: number]; commit: [value: number] }>();

const id = useId();
const live = ref(value);
watch(
  () => value,
  (next) => (live.value = next),
);

function move(next: number) {
  live.value = next;
  emit("input", next);
}
</script>
