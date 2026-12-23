<template>
  <MapTableFight v-if="fightId" :key="fightId" :encounter-id="fightId" />
  <div v-else class="relative h-dvh w-screen bg-black">
    <Transition v-if="surfaceSettled && place" :name="crossfade ? 'table-fade' : ''">
      <MapTablePicture v-if="showPicture" key="picture" :place-id="placeId" class="absolute inset-0" />
      <MapTableExplore v-else-if="thisSurface || !hasMap" key="map" :place-id="placeId" class="absolute inset-0" />
      <MapTablePlainMap v-else key="plain" :place-id="placeId" class="absolute inset-0" />
    </Transition>
    <!-- What the DM presents to the table (#1299), over the map or the picture; a fight is decided above and wins. -->
    <MapTablePresented />
  </div>
  <!-- The Table screen has no bar of its own, so Chat sits in the corner the map leaves empty. -->
  <div class="fixed top-3 right-3 z-20 rounded-md bg-black/60 text-white">
    <ChatButton class="text-white" />
  </div>
</template>

<script setup lang="ts">
/**
 * One Table screen per map (epic #1133 decision 6), open on the TV for the whole session. It follows the party while
 * they explore and shows a fight on this map (ribbon, monsters, whose turn) while one is live, then goes back to
 * exploring: the switch is the campaign's running encounter appearing on, or leaving, this map. A presentation the DM
 * sends to this screen (#1299) lies over the map or the picture, never over a fight. It never writes.
 */
import ChatButton from "@/components/layout/ChatButton.vue";
import { computed, onBeforeUnmount, onMounted } from "vue";
import { useRoute } from "vue-router";
import MapTableExplore from "@/components/table/MapTableExplore.vue";
import MapTablePlainMap from "@/components/table/MapTablePlainMap.vue";
import MapTablePicture from "@/components/table/MapTablePicture.vue";
import MapTablePresented from "@/components/table/MapTablePresented.vue";
import MapTableFight from "@/components/table/MapTableFight.vue";
import { useEncounterRoom, useLocationBattleSurface } from "@/composables/encounters/useEncounterRoom";
import { useRunningEncounters } from "@/composables/encounters/useEncounterLive";
import { useBookNook } from "@/composables/bookNook/useBookNooks";
import { useShownNook } from "@/composables/bookNook/useShownNook";
import { useTableShows } from "@/composables/bookNook/useTableShows";
import { useLocation } from "@/composables/locations/useLocations";
import { hasAnyMapLayer } from "@/lib/locations/mapStack";
import { prefersReducedMotion } from "@/lib/motion";
import { useWindowHost } from "@/mapwright/public/usePlaceMap";
import { parseWindow } from "@/mapwright/public/window";
import { useAppUiStore } from "@/stores/ui/app";

const route = useRoute();
const placeId = computed(() => route.params.id as string);

// A campaign runs one encounter at a time; its map place is the site for a fight in a room, else its own place.
const { firstRunning } = useRunningEncounters();
const runningId = computed(() => firstRunning.value?.encounter_id ?? "");
const { surface: fightSurface } = useEncounterRoom(runningId);
const { surface: thisSurface, settled: surfaceSettled } = useLocationBattleSurface(placeId);

const fightId = computed(() => {
  const there = fightSurface.value?.mapLocation.id;
  return runningId.value && there && there === thisSurface.value?.mapLocation.id ? runningId.value : null;
});

// The living picture (#1142): shown when this place has one and either there is no map at all or the DM chose
// Picture. A map without a grid is still a map (a town's picture), so it keeps the picture away and is shown plain. A fight is decided above and always shows the map. Picture and map never draw together; they crossfade.
// Nothing is chosen until the map's reads have answered: a TV must not flash the picture while a map is loading.
const { data: place } = useLocation(placeId);
const { tableShows } = useTableShows();
// A window on an ancestor's map has no layer of its own; it counts while its ancestor is still being read.
const isWindow = computed(() => !!parseWindow(place.value?.map_recipe));
const { host, pending: hostPending } = useWindowHost(() => (isWindow.value ? place.value : null));
const hasWindowMap = computed(() => isWindow.value && (hostPending.value || !!host.value?.place.map_url));
const hasMap = computed(() => !!thisSurface.value || hasAnyMapLayer(place.value) || hasWindowMap.value);
// A nook this viewer hides (Hide AI art, #1178) is no nook: the Table shows what a place without one shows.
const { data: heldNook } = useBookNook(computed(() => place.value?.book_nook_id ?? null));
const shownNook = useShownNook(heldNook);
const nookWithheld = computed(() => !!heldNook.value && !shownNook.value);
const showPicture = computed(
  () => !!place.value?.book_nook_id && !nookWithheld.value && (!hasMap.value || tableShows.value === "picture"),
);
const crossfade = !prefersReducedMotion();

// Chromeless, like the Scriptorium: no sidebar or top bar on a screen the table looks at.
const appUi = useAppUiStore();
onMounted(() => {
  appUi.editorFocus = true;
});
onBeforeUnmount(() => {
  appUi.editorFocus = false;
});
</script>

<style scoped>
/* Both layers are absolute and stacked; the outgoing one cannot be touched while it fades. */
.table-fade-enter-active,
.table-fade-leave-active {
  transition: opacity 0.6s ease;
}
.table-fade-leave-active {
  pointer-events: none;
}
.table-fade-enter-from,
.table-fade-leave-to {
  opacity: 0;
}
</style>
