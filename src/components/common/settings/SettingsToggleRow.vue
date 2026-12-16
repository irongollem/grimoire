<template>
  <div class="flex items-center justify-between pointer-coarse:min-h-11">
    <div>
      <p class="text-label-lg text-foreground">{{ label }}</p>
      <p class="text-caption text-muted-foreground italic">{{ description }}</p>
    </div>
    <ToggleSwitch
      size="lg"
      :model-value="modelValue"
      :aria-label="label"
      class="ml-3"
      @update:model-value="emit('update:modelValue', $event)"
    />
  </div>
</template>

<script setup lang="ts">
import ToggleSwitch from "@/components/common/controls/ToggleSwitch.vue";

defineProps<{
  modelValue: boolean;
  label: string;
  description: string;
}>();

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void;
}>();
</script>
