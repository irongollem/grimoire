<template>
  <!-- The player's details card (frames 15 and 20 to 22): the DM's paper, read only. -->
  <AtlasDetailsPaper :in-sheet="inSheet" :wide="ui.atlasDetailsWide" :has-place="!!location">
    <template #slip>
      <AtlasDetailsSlip v-if="location" :index="index" :location="location" @open="emit('open')" />
    </template>
    <AtlasDetailsState :loading="loading" :failed="failed">
      <PlayerAtlasPlace
        v-if="location"
        :key="location.id"
        :index="index"
        :location="location"
        :compact="phone"
        @select="emit('select', $event)"
      />
    </AtlasDetailsState>
  </AtlasDetailsPaper>
</template>

<script setup lang="ts">
import { watch } from "vue";
import AtlasDetailsPaper from "@/components/locations/atlas/AtlasDetailsPaper.vue";
import AtlasDetailsSlip from "@/components/locations/atlas/AtlasDetailsSlip.vue";
import AtlasDetailsState from "@/components/locations/atlas/AtlasDetailsState.vue";
import PlayerAtlasPlace from "@/components/player/atlas/PlayerAtlasPlace.vue";
import { useBelow } from "@/composables/useBreakpoint";
import { useMarkRead } from "@/composables/player/useReadItems";
import type { AtlasIndex } from "@/lib/locations/tree";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { Location } from "@/types/location.types";

const { location, index, inSheet = false } = defineProps<{
  location: Location | null;
  loading: boolean;
  failed: boolean;
  index: AtlasIndex;
  /** Below `lg` the card is the page of the bottom sheet: no paper of its own, and it cannot be folded. */
  inSheet?: boolean;
}>();
const emit = defineEmits<{ select: [id: string]; open: [] }>();

const ui = useLocationsUiStore();
const phone = useBelow("lg");
const { mutate: markRead } = useMarkRead();
// A place is new until its details have been in front of the player.
watch(
  () => (inSheet || ui.atlasDetailsOpen ? (location?.id ?? null) : null),
  (id) => {
    if (id) markRead({ entityType: "location", entityId: id });
  },
  { immediate: true },
);
</script>
