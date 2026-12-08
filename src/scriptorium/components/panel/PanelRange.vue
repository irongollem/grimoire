<template>
  <PanelField :label="label">
    <div class="flex items-center gap-3">
      <AppRange
        class="flex-1"
        :model-value="modelValue"
        :min="min"
        :max="max"
        :aria-label="label"
        @update:model-value="(v) => emit('update:modelValue', v)"
      />
      <span class="w-8 text-right text-caption-sm tabular-nums text-muted-foreground">{{ Math.round(modelValue) }}</span>
    </div>
  </PanelField>
</template>

<script setup lang="ts">
import AppRange from "@/components/common/controls/AppRange.vue";
import PanelField from "@/scriptorium/components/panel/PanelField.vue";

defineProps<{ label: string; modelValue: number; min: number; max: number }>();
const emit = defineEmits<{ "update:modelValue": [value: number] }>();
</script>
