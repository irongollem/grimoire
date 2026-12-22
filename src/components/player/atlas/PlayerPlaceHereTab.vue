<template>
  <div class="flex flex-col gap-4">
    <section v-if="places.length" data-here="places">
      <h3 class="text-body font-semibold text-foreground">Places you know</h3>
      <div class="flex flex-col">
        <PlaceRow
          v-for="place in places"
          :key="place.id"
          :name="place.name"
          :dot="LOCATION_TYPE_COLORS[place.location_type]"
          :meta="meta(place)"
          :dim="isLocationOutOfEra(place, todayYear)"
          @click="emit('select', place.id)"
        />
      </div>
    </section>
    <section v-if="rooms.length" class="flex flex-col gap-1" data-here="rooms">
      <h3 class="flex items-baseline justify-between gap-2 text-body font-semibold text-foreground">
        {{ roomsLabel }}
        <span class="text-caption text-muted-foreground">{{ waysLabel }}</span>
      </h3>
      <PlayerSiteRooms :rooms="rooms" />
    </section>
    <section v-if="hasWares" class="flex flex-col gap-2" data-here="wares">
      <h3 class="text-body font-semibold text-foreground">Wares</h3>
      <PlayerStoreWares :location-id="location.id" />
    </section>
    <section v-if="npcs.length" class="flex flex-col gap-2" data-here="people">
      <h3 class="text-body font-semibold text-foreground">People here</h3>
      <PlayerPlacePeople :npcs="npcs" @open="openNpc = $event" />
    </section>
    <section v-if="boards.length" class="flex flex-col gap-2" data-here="boards">
      <h3 class="text-body font-semibold text-foreground">Notice board</h3>
      <PlayerPlaceBoards :boards="boards" />
    </section>
    <PlayerNpcLightbox :npc="openNpc" :place="location.name" @close="openNpc = null" />
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { storeToRefs } from "pinia";
import PlaceRow from "@/components/locations/place/tabs/PlaceRow.vue";
import PlayerStoreWares from "@/components/locations/place/PlayerStoreWares.vue";
import PlayerNpcLightbox from "@/components/player/PlayerNpcLightbox.vue";
import PlayerPlaceBoards from "@/components/player/place/PlayerPlaceBoards.vue";
import PlayerPlacePeople from "@/components/player/place/PlayerPlacePeople.vue";
import PlayerSiteRooms from "@/components/player/place/PlayerSiteRooms.vue";
import type { ExploredRoom } from "@/composables/locations/usePlayerVisibleSiteState";
import { isLocationOutOfEra } from "@/lib/locations/era";
import { hasAnyMapLayer } from "@/lib/locations/mapStack";
import { useCampaignStore } from "@/stores/campaign";
import { LOCATION_TYPE_COLORS, LOCATION_TYPE_LABELS, type Location, type LocationSummary } from "@/types/location.types";
import type { PlayerNoticeBoard } from "@/types/noticeBoard.types";
import type { PlayerNpc } from "@/types/npc.types";

defineProps<{
  location: Location;
  /** The revealed places inside this one. */
  places: LocationSummary[];
  rooms: ExploredRoom[];
  roomsLabel: string;
  waysLabel: string;
  hasWares: boolean;
  npcs: PlayerNpc[];
  boards: PlayerNoticeBoard[];
}>();
const emit = defineEmits<{ select: [id: string] }>();

const { todayYear } = storeToRefs(useCampaignStore());
const openNpc = ref<PlayerNpc | null>(null);

function meta(place: LocationSummary): string {
  const type = LOCATION_TYPE_LABELS[place.location_type].toLowerCase();
  // The projection hands back a map's columns only when the map is shared.
  const row = place as Location;
  return row.is_map_shared && hasAnyMapLayer(row) ? `${type} · has a map` : type;
}
</script>
