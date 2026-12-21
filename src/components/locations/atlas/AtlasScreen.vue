<template>
  <!--
    The Atlas (#1460, design 13): one map edge to edge with the places card on the left and the details card on the
    right, floating over it (frames 01 to 03). Below `lg` the same three stand in one column.
  -->
  <div ref="root" class="relative flex flex-col gap-3 max-lg:p-3 lg:block lg:min-h-0 lg:flex-1 lg:overflow-hidden">
    <div
      class="z-10 lg:pointer-events-none lg:absolute lg:top-3 lg:bottom-3 lg:left-3 lg:max-w-[calc(100%-1.5rem)] lg:*:pointer-events-auto"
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
      <div class="relative max-lg:h-[55dvh] max-lg:shrink-0 lg:absolute lg:inset-0">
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

      <div
        v-if="hasDetails"
        class="z-10 lg:pointer-events-none lg:absolute lg:top-3 lg:bottom-3 lg:flex lg:max-w-[calc(100%-1.5rem)] lg:items-start lg:justify-end lg:*:pointer-events-auto"
        :class="ui.atlasDetailsOpen && cards.chatTab.value ? 'lg:right-[2.875rem]' : 'lg:right-3'"
      >
        <AtlasDetailsCard
          :location="detailPlace"
          :loading="detailLoading"
          :failed="detailFailed"
          :index="index"
          :today-year="todayYear"
          :editing="editing"
          :in-flow="belowLg"
          @select="pick"
          @open="cards.openDetails"
        />
      </div>
    </template>

    <PaywallModal v-model="showPaywall" resource="locations" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from "vue";
import { useElementSize } from "@vueuse/core";
import { storeToRefs } from "pinia";
import { useRoute } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import AtlasDetailsCard from "@/components/locations/atlas/AtlasDetailsCard.vue";
import AtlasPlacesCard from "@/components/locations/atlas/AtlasPlacesCard.vue";
import AtlasTable from "@/components/locations/atlas/AtlasTable.vue";
import { useCreateGate } from "@/composables/billing/useCreateGate";
import { useAtlasCards } from "@/composables/locations/useAtlasCards";
import { useAtlasSelection } from "@/composables/locations/useAtlasSelection";
import { atlasTabOf } from "@/lib/locations/atlasCards";
import { scrollParentOf } from "@/lib/scrollParent";
import { useCampaignStore } from "@/stores/campaign";
import { useLocationsUiStore } from "@/stores/ui/locations";

const ui = useLocationsUiStore();
const route = useRoute();
const { todayYear } = storeToRefs(useCampaignStore());
const { index, isLoading, isError, at, tableId, tablePlace, detailPlace, detailLoading, detailFailed, select } =
  useAtlasSelection();

const root = useTemplateRef<HTMLElement>("root");
const table = useTemplateRef<InstanceType<typeof AtlasTable>>("table");
const { width } = useElementSize(root);

const editing = computed(() => route.query.edit === "true");
const hasDetails = computed(() => !!detailPlace.value || detailLoading.value || detailFailed.value);
const cards = useAtlasCards({
  width: () => width.value,
  tab: () => atlasTabOf(route.query),
  editing: () => editing.value,
  hasDetails: () => hasDetails.value,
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

// Below lg the list and the place take turns on one page that the layout's `<main>` scrolls: a place starts at its
// top, and going back to the list puts it where the DM was reading.
let listScrollTop = 0;
watch([() => ui.atlasPlacesOpen, at], async ([listOpen], [wasOpen]) => {
  if (!belowLg.value || !root.value) return;
  const scroller = scrollParentOf(root.value);
  if (!scroller) return;
  if (wasOpen && !listOpen) listScrollTop = scroller.scrollTop;
  await nextTick();
  scroller.scrollTop = listOpen && !wasOpen ? listScrollTop : listOpen ? scroller.scrollTop : 0;
});
</script>
