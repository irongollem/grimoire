<template>
  <span class="rounded px-1.5 py-0.5 text-label font-bold" :style="{ backgroundColor: color + '22', color }">{{ LOCATION_TYPE_LABELS[type] }}</span>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { LOCATION_TYPE_COLORS, LOCATION_TYPE_LABELS, type LocationType } from "@/types/location.types";

const { type } = defineProps<{ type: LocationType }>();
const color = computed(() => LOCATION_TYPE_COLORS[type]);
</script>
