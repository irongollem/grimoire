<template>
  <ul class="flex flex-col gap-1">
    <li v-for="r in roads" :key="r.road.id" class="text-caption text-foreground">
      <span class="font-semibold">{{ r.name }}</span>
      <span class="text-muted-foreground"> · {{ roadText(r.road) }}</span>
    </li>
  </ul>
</template>

<script setup lang="ts">
import type { KnownRoad } from "@/composables/locations/usePlayerKnownRoads";
import { roadText } from "@/lib/travel/roads";

defineProps<{ roads: KnownRoad[] }>();
</script>
