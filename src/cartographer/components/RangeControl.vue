<template>
  <label class="text-label text-muted-foreground" :for="id">{{ label }}</label>
  <AppRange :id="id" v-model="value" :min="min" :max="max" :step="step" class="w-32" />
  <span class="text-caption text-muted-foreground tabular-nums">{{ readout }}</span>
</template>

<script setup lang="ts">
import AppRange from "@/components/common/controls/AppRange.vue";
// A labelled range with a read-out beside it. The one range input of the Cartographer's slips: the brush size, and the
// wall finder's sensitivity and pull-in (#1197).
defineProps<{ id: string; label: string; min: number; max: number; step: number; readout: string }>();
const value = defineModel<number>({ required: true });
</script>
