<template>
  <!--
    The Atlas (#1460, design 13): one map edge to edge with the places card on the left and the details card on the
    right, floating over it (frames 01 to 03). Below `lg` the screen is just as still: the map fills it, the place
    sits in a bottom sheet over it (frames 17 and 18) and the list, when open, is the whole view (frame 19). The
    page never scrolls; the layout's `<main>` leaves exactly the room between its bars.
  -->
  <!--
    On a phone the layout's <main> keeps 4.5rem for the fixed bottom bar, which is a little taller than the bar, so a
    strip of bare page showed between the sheet and the bar. The screen runs a hand's breadth under the bar (which
    covers it) so the sheet meets it.
  -->
  <div ref="root" class="relative min-h-0 flex-1 overflow-clip barnav:max-lg:-mb-3">
    <!-- On a phone the folded slip is the table's own Places button (frame 17), so only the open list is drawn here. -->
    <div
      v-if="!belowLg || ui.atlasPlacesOpen"
      class="pointer-events-none absolute z-10 *:pointer-events-auto"
      :class="belowLg && ui.atlasPlacesOpen ? 'inset-0' : 'top-3 bottom-3 left-3 max-w-[calc(100%-1.5rem)]'"
    >
      <AtlasPlacesCard
        :open="ui.atlasPlacesOpen"
        @select="pick"
        @fold="ui.atlasPlacesOpen = false"
        @unfold="cards.openPlaces"
      />
    </div>

    <!-- On a phone the open place list is the whole view. -->
    <template v-if="!(belowLg && ui.atlasPlacesOpen)">
      <div class="absolute inset-0">
        <AtlasTable
          ref="table"
          :place="tablePlace"
          :index="index"
          :free="cards.free.value"
          :loading="isLoading || !!tableId || index.byId.size > 0"
          :crumb="atlasTabOf(route.query) !== 'notice-boards'"
          @select="go"
          @open-details="cards.openDetails"
        >
          <template #empty>
            <div data-slip class="flex w-max max-w-xs flex-col items-center gap-2 bg-card px-4 py-3 text-center">
              <p v-if="isError" role="alert" class="text-body text-muted-foreground">
                Your places could not be read. Reload the Atlas.
              </p>
              <template v-else>
                <h2 class="text-heading-sm font-bold text-foreground">No locations yet</h2>
                <p class="text-body text-muted-foreground">Chart the lands, cities, and dungeons of your realm.</p>
                <AppButton variant="primary" size="md" label="Add your first location" @click="handleNew" />
              </template>
            </div>
          </template>
        </AtlasTable>
      </div>

      <template v-if="hasDetails">
        <AtlasSheet v-if="belowLg" :available="height">
          <AtlasDetailsCard
            :location="detailPlace"
            :loading="detailLoading"
            :failed="detailFailed"
            :index="index"
            :today-year="todayYear"
            :editing="editing"
            in-sheet
            @select="pick"
            @open="cards.openDetails"
          />
        </AtlasSheet>
        <div
          v-else
          class="pointer-events-none absolute top-3 bottom-3 z-10 flex max-w-[calc(100%-1.5rem)] items-start justify-end *:pointer-events-auto"
          :class="ui.atlasDetailsOpen && cards.chatTab.value ? 'right-[2.875rem]' : 'right-3'"
        >
          <AtlasDetailsCard
            :location="detailPlace"
            :loading="detailLoading"
            :failed="detailFailed"
            :index="index"
            :today-year="todayYear"
            :editing="editing"
            @select="pick"
            @open="cards.openDetails"
          />
        </div>
      </template>
    </template>

    <PaywallModal v-model="showPaywall" resource="locations" />
  </div>
</template>

<script setup lang="ts">
import { computed, useTemplateRef, watch } from "vue";
import { useElementSize } from "@vueuse/core";
import { storeToRefs } from "pinia";
import { useRoute } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import AtlasDetailsCard from "@/components/locations/atlas/AtlasDetailsCard.vue";
import AtlasPlacesCard from "@/components/locations/atlas/AtlasPlacesCard.vue";
import AtlasSheet from "@/components/locations/atlas/AtlasSheet.vue";
import AtlasTable from "@/components/locations/atlas/AtlasTable.vue";
import { useCreateGate } from "@/composables/billing/useCreateGate";
import { useAtlasCards } from "@/composables/locations/useAtlasCards";
import { useAtlasSelection } from "@/composables/locations/useAtlasSelection";
import { atlasTabOf } from "@/lib/locations/atlasCards";
import { sheetPx } from "@/lib/locations/atlasSheet";
import { useCampaignStore } from "@/stores/campaign";
import { useLocationsUiStore } from "@/stores/ui/locations";

const ui = useLocationsUiStore();
const route = useRoute();
const { todayYear } = storeToRefs(useCampaignStore());
const { index, isLoading, isError, at, tableId, tablePlace, detailPlace, detailLoading, detailFailed, select } =
  useAtlasSelection();

const root = useTemplateRef<HTMLElement>("root");
const table = useTemplateRef<InstanceType<typeof AtlasTable>>("table");
const { width, height } = useElementSize(root);

const editing = computed(() => route.query.edit === "true");
const hasDetails = computed(() => !!detailPlace.value || detailLoading.value || detailFailed.value);
const cards = useAtlasCards({
  width: () => width.value,
  tab: () => atlasTabOf(route.query),
  editing: () => editing.value,
  hasDetails: () => hasDetails.value,
  sheetPx: () => sheetPx(ui.atlasSheetHeight, height.value),
});
const { belowLg } = cards;

const { showPaywall, handleNew } = useCreateGate("locations", "/locations/new");

/** A place picked in the list or the details card: travel there, with the zoom where the map on screen allows one. */
function pick(id: string): void {
  if (belowLg.value) ui.atlasPlacesOpen = false;
  if (id !== at.value && table.value) void table.value.travelTo(id);
  else select(id);
}

// A new place is asked for on the map (frame 25), so a list that covers the map steps aside.
watch(() => ui.atlasNewPlace, (asked) => {
  if (asked && belowLg.value) ui.atlasPlacesOpen = false;
});

/** The table has already travelled. */
function go(id: string): void {
  if (belowLg.value) ui.atlasPlacesOpen = false;
  select(id);
}
</script>
