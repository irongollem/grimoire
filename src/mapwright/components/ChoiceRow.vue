<template>
  <div class="@container flex flex-col gap-1.5 [@media(max-height:56rem)]:gap-0.5">
    <span class="text-label-lg [@media(max-height:56rem)]:text-label-md">{{ row.label }}</span>
    <SegmentedControl
      :model-value="row.value"
      :options="row.options"
      :aria-label="row.label"
      :disabled="disabled"
      size="md"
      :class="row.square ? 'grid grid-cols-2 @min-[21rem]:flex' : undefined"
      block
      @update:model-value="row.pick"
    />
  </div>
</template>

<script lang="ts">
/** A choice whose words are its values with a capital. */
export const choiceOptions = (values: readonly string[]) =>
  values.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }));
</script>

<script setup lang="ts">
/** One labelled choice of the roll screen: a name over a segmented control (#1456). */
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";

export interface Choice {
  label: string;
  value: string;
  /** Four long words: two by two where the panel is too narrow for one line. */
  square?: boolean;
  options: { value: string; label: string }[];
  pick: (value: string) => void;
}

defineProps<{ row: Choice; disabled?: boolean }>();
</script>
