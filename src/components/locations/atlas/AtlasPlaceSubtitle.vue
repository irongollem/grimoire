<template>
  <!-- The DM's line: what and where, then what only the DM reads about it. -->
  <AtlasPlaceSubtitleLine :index="index" :location="location" :tail="tail" @select="emit('select', $event)" />
</template>

<script setup lang="ts">
import { computed } from "vue";
import AtlasPlaceSubtitleLine from "@/components/locations/atlas/AtlasPlaceSubtitleLine.vue";
import { usePlaceLocationState } from "@/composables/locations/usePlaceLocationState";
import { subtitleTail, type PlaceFacts } from "@/lib/locations/placeSubtitle";
import { isInteriorType } from "@/lib/locations/tiers";
import type { AtlasIndex } from "@/lib/locations/tree";
import { LOCATION_STATE_FACTS } from "@/types/locationState.types";
import type { Location } from "@/types/location.types";

const { index, location, levels, questCount } = defineProps<{
  index: AtlasIndex;
  location: Location;
  /** The levels a site stacks, or null. */
  levels: number | null;
  questCount: number;
}>();
const emit = defineEmits<{ select: [id: string] }>();

const { stateOf } = usePlaceLocationState(computed(() => location.id));
const facts = computed<PlaceFacts>(() => Object.fromEntries(LOCATION_STATE_FACTS.map((f) => [f, stateOf(f)?.value])));
const tail = computed(() =>
  subtitleTail({ levels, questCount, interior: isInteriorType(location.location_type), facts: facts.value }),
);
</script>
