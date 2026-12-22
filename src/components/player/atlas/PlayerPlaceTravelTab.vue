<template>
  <div class="flex flex-col gap-4">
    <section v-if="roads.length" class="flex flex-col gap-2" data-travel="roads">
      <h3 class="text-body font-semibold text-foreground">Roads from here</h3>
      <PlayerPlaceRoads :roads="roads" />
    </section>
    <PlayerConnectionsList kind="location" :id="placeId" />
  </div>
</template>

<script setup lang="ts">
import PlayerPlaceRoads from "@/components/player/place/PlayerPlaceRoads.vue";
import PlayerConnectionsList from "@/components/player/people/PlayerConnectionsList.vue";
import type { KnownRoad } from "@/composables/locations/usePlayerKnownRoads";

defineProps<{ placeId: string; roads: KnownRoad[] }>();
</script>
