<template>
  <input
    ref="el"
    type="range"
    v-bind="$attrs"
    :class="cn(rangeVariants({ size, accent }), className)"
    :min="min"
    :max="max"
    :step="step"
    :value="model"
    :disabled="disabled"
    @input="onInput"
    @change="onChange"
  />
</template>

<script setup lang="ts">
/**
 * A slider (#1424): the native range input with the app's one track-and-thumb recipe. Native on purpose, as
 * AppCheckbox is: arrow keys, Page Up/Down, Home/End and the screen-reader value come free.
 *
 * `v-model` is a number, written on every move; `commit` fires once when the DM lets go (the native `change`),
 * for a caller that saves or records an undo step only then. `class` sets the width and layout (`w-28`,
 * `flex-1`); everything else about the control is the recipe's. `id`, `aria-label` and `title` pass through to
 * the input.
 */
import { useTemplateRef, type HTMLAttributes } from "vue";
import { cn } from "@/lib/utils";
import { rangeVariants, type RangeAccent, type RangeSize } from "./rangeVariants";

defineOptions({ inheritAttrs: false });

const model = defineModel<number>({ required: true });

const {
  // The native defaults, so a converted site that never set one keeps its behaviour.
  min = 0,
  max = 100,
  step = 1,
  size = "md",
  accent = "primary",
  disabled = false,
  class: className,
} = defineProps<{
  min?: number;
  max?: number;
  step?: number;
  size?: RangeSize;
  accent?: RangeAccent;
  disabled?: boolean;
  class?: HTMLAttributes["class"];
}>();

const emit = defineEmits<{ commit: [value: number] }>();

const el = useTemplateRef<HTMLInputElement>("el");
/** For a caller that opens the slider from a readout and moves focus straight onto it (SoundTrimControl). */
defineExpose({ focus: () => el.value?.focus() });

function valueOf(event: Event): number {
  return Number((event.target as HTMLInputElement).value);
}

function onInput(event: Event) {
  model.value = valueOf(event);
}

// Read from the event, not the model: an arrow key fires `input` and `change` in the same task, before the
// parent's new value has come back down, so the model would still hold the old one.
function onChange(event: Event) {
  emit("commit", valueOf(event));
}
</script>
