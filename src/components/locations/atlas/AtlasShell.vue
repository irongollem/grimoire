<template>
  <!--
    The Atlas (#1460, design 13): one map edge to edge with the places card on the left and the details card on the
    right, floating over it (frames 01 to 03, and 15 for a player). Below `lg` the screen is just as still: the map
    fills it, the place sits in a bottom sheet over it (frames 17 and 18) and the list, when open, is the whole view
    (frame 19). The page never scrolls; the layout's `<main>` leaves exactly the room between its bars.
    This is the arrangement only. The DM's screen (`AtlasScreen`) and the player's (`PlayerAtlasView`) put their own
    table and cards in the slots, and what they read comes from the `AtlasSource` in force.
  -->
  <div ref="root" class="relative min-h-0 flex-1 overflow-clip">
    <!-- On a phone the folded slip is the table's own Places button (frame 17), so only the open list is drawn here. -->
    <div
      v-if="!belowLg || ui.atlasPlacesOpen"
      class="pointer-events-none absolute z-10 *:pointer-events-auto"
      :class="belowLg && ui.atlasPlacesOpen ? 'inset-0' : 'top-3 bottom-3 left-3 max-w-[calc(100%-1.5rem)]'"
    >
      <slot name="places" :open="ui.atlasPlacesOpen" :pick="pick" :fold="fold" :unfold="cards.openPlaces" />
    </div>

    <!-- On a phone the open place list is the whole view. -->
    <template v-if="!(belowLg && ui.atlasPlacesOpen)">
      <div class="absolute inset-0">
        <slot
          name="table"
          :set-table="setTable"
          :place="tablePlace"
          :index="index"
          :free="cards.free.value"
          :loading="isLoading || !!tableId || index.byId.size > 0"
          :failed="isError"
          :go="go"
          :open-details="cards.openDetails"
        />
      </div>

      <template v-if="hasDetails">
        <AtlasSheet v-if="belowLg" :available="height">
          <slot name="details" :location="detailPlace" :loading="detailLoading" :failed="detailFailed" :index="index" :in-sheet="true" :pick="pick" :open="cards.openDetails" />
        </AtlasSheet>
        <div
          v-else
          class="pointer-events-none absolute top-3 bottom-3 z-10 flex max-w-[calc(100%-1.5rem)] items-start justify-end *:pointer-events-auto"
          :class="ui.atlasDetailsOpen && cards.chatTab.value ? 'right-[2.875rem]' : 'right-3'"
        >
          <slot name="details" :location="detailPlace" :loading="detailLoading" :failed="detailFailed" :index="index" :in-sheet="false" :pick="pick" :open="cards.openDetails" />
        </div>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, useTemplateRef, watch } from "vue";
import { useElementSize } from "@vueuse/core";
import AtlasSheet from "@/components/locations/atlas/AtlasSheet.vue";
import { useAtlasCards } from "@/composables/locations/useAtlasCards";
import { useAtlasSelection } from "@/composables/locations/useAtlasSelection";
import type { AtlasTab } from "@/lib/locations/atlasCards";
import { sheetPx } from "@/lib/locations/atlasSheet";
import { useLocationsUiStore } from "@/stores/ui/locations";

const { tab = "places", editing = false, hasChatTab = true } = defineProps<{
  tab?: AtlasTab;
  editing?: boolean;
  hasChatTab?: boolean;
}>();

const ui = useLocationsUiStore();
const { index, isLoading, isError, at, tableId, tablePlace, detailPlace, detailLoading, detailFailed, select } =
  useAtlasSelection();

const root = useTemplateRef<HTMLElement>("root");
const { width, height } = useElementSize(root);

const hasDetails = computed(() => !!detailPlace.value || detailLoading.value || detailFailed.value);
const cards = useAtlasCards({
  width: () => width.value,
  tab: () => tab,
  editing: () => editing,
  hasDetails: () => hasDetails.value,
  sheetPx: () => sheetPx(ui.atlasSheetHeight, height.value),
  hasChatTab,
});
const { belowLg } = cards;

// A link to the boards must show them. It is watched here because below `lg` a folded places card is not mounted.
watch(
  () => tab,
  (next) => {
    if (next === "notice-boards" && !ui.atlasPlacesOpen) cards.openPlaces();
  },
  { immediate: true },
);

/** The table in the `table` slot, for the travel zoom. */
let table: { travelTo: (id: string) => unknown } | null = null;
function setTable(instance: unknown): void {
  table = instance as typeof table;
}

/** A place picked in the list or the details card: travel there, with the zoom where the map on screen allows one. */
function pick(id: string): void {
  if (belowLg.value) ui.atlasPlacesOpen = false;
  if (id !== at.value && table) void table.travelTo(id);
  else select(id);
}

/** The table has already travelled. */
function go(id: string): void {
  if (belowLg.value) ui.atlasPlacesOpen = false;
  select(id);
}

function fold(): void {
  ui.atlasPlacesOpen = false;
}
</script>
