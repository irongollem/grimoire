<template>
  <ul class="flex flex-col gap-1">
    <li v-for="room in rooms" :key="room.spaceLocationId" class="flex items-center gap-2 px-1 py-1">
      <span class="min-w-0 flex-1 truncate text-body text-foreground">{{ room.name }}</span>
      <IconShieldCheck v-if="room.isCleared" class="h-3.5 w-3.5 shrink-0 text-tone-success" aria-label="Cleared" title="Cleared" />
      <IconLoot v-if="room.isLooted" class="h-3.5 w-3.5 shrink-0 text-tone-caution" aria-label="Looted" title="Looted" />
    </li>
  </ul>
</template>

<script setup lang="ts">
import type { ExploredRoom } from "@/composables/locations/usePlayerVisibleSiteState";
import { IconLoot, IconShieldCheck } from "@/lib/icons";

defineProps<{ rooms: ExploredRoom[] }>();
</script>
