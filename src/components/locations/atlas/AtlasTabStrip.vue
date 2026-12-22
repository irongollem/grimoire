<template>
  <!-- The details card's tabs, the DM's and the player's: equal widths, touch sized on a phone. -->
  <TabBar
    :tabs="tabs"
    :model-value="modelValue"
    :wrapper-class="compact ? '[&>button]:min-h-11 [&>button]:flex-1 [&>button]:justify-center [&>button]:px-1' : '[&>button]:flex-1 [&>button]:justify-center [&>button]:px-1'"
    @update:model-value="emit('update:modelValue', $event)"
  />
</template>

<script setup lang="ts">
import TabBar, { type TabItem } from "@/components/common/controls/TabBar.vue";
import type { PlaceTab } from "@/stores/ui/locations";

const { tabs, modelValue, compact = false } = defineProps<{
  tabs: TabItem<PlaceTab>[];
  modelValue: PlaceTab;
  compact?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [tab: PlaceTab] }>();
</script>
