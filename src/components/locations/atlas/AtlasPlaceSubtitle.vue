<template>
  <!-- "Building in Redbrook · 2 quests" (frames 17, 18, 23, 28). The parent is the step up, as in the desk trail. -->
  <p class="text-caption text-muted-foreground" data-testid="place-subtitle">
    <span>{{ typeLabel }}</span>
    <template v-if="parent">
      in
      <AppButton variant="link" size="inline-xs" class="align-baseline" :label="parent.name" @click="emit('select', parent.id)" />
    </template>
    <template v-else-if="!interior"> · top of the Atlas</template>
    <template v-if="tail.length"> · {{ tail.join(" · ") }}</template>
  </p>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { usePlaceLocationState } from "@/composables/locations/usePlaceLocationState";
import { subtitleTail, type PlaceFacts } from "@/lib/locations/placeSubtitle";
import { isInteriorType } from "@/lib/locations/tiers";
import type { AtlasIndex } from "@/lib/locations/tree";
import { LOCATION_STATE_FACTS } from "@/types/locationState.types";
import { LOCATION_TYPE_LABELS, type Location } from "@/types/location.types";

const { index, location, levels, questCount } = defineProps<{
  index: AtlasIndex;
  location: Location;
  /** The levels a site stacks, or null. */
  levels: number | null;
  questCount: number;
}>();
const emit = defineEmits<{ select: [id: string] }>();

const typeLabel = computed(() => LOCATION_TYPE_LABELS[location.location_type]);
const interior = computed(() => isInteriorType(location.location_type));
// A room's lead is its kind alone (frame 28): the site it is in is the map bar's, and its way up.
const parent = computed(() => (interior.value || !location.parent_id ? null : (index.byId.get(location.parent_id) ?? null)));

const { stateOf } = usePlaceLocationState(computed(() => location.id));
const facts = computed<PlaceFacts>(() => Object.fromEntries(LOCATION_STATE_FACTS.map((f) => [f, stateOf(f)?.value])));
const tail = computed(() => subtitleTail({ levels, questCount, interior: interior.value, facts: facts.value }));
</script>
