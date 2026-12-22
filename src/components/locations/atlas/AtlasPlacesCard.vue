<template>
  <AtlasPlacesFrame
    v-model:search="locationsUi.locationsSearch"
    v-model:type="locationsUi.locationsFilterType"
    :open="open"
    :count="isLoading || isError ? null : allLocations.length"
    :phone="phone"
    :width="width"
    :has-active-filters="locationsUi.locationsHasActiveFilters"
    :searchable="tab === 'places'"
    :resizable="tab === 'places'"
    @fold="$emit('fold')"
    @unfold="unfoldPlaces"
    @clear="locationsUi.resetLocationsFilters()"
    @submit="openFirstMatch"
  >
    <template #help>
      <ManualHelpLink :page="tab === 'places' ? 'atlas-locations' : 'atlas-notice-boards'" />
    </template>
    <template #actions>
      <AtlasNewMenu
        v-if="tab === 'places'"
        :at="at"
        :gate-quota-error="gateQuotaError"
        @place-inside="newInside"
        @place-anywhere="handleNew"
      />
      <ListCreateButton v-else label="New Notice Board" mobile-label="Board" @click="router.push('/notice-boards/new')" />
    </template>
    <template #tabs>
      <TabBar :tabs="TABS" :model-value="tab" wrapper-class="[&>button]:flex-1 [&>button]:justify-center" @update:model-value="setTab" />
    </template>

    <NoticeBoardsList v-if="tab === 'notice-boards'" in-card />
    <AtlasPlacesList
      v-else
      :index="index"
      :matches="matches"
      :text-only-ids="textOnlyIds"
      :is-filtered="locationsUi.locationsHasActiveFilters"
      :total-count="allLocations.length"
      :today-year="todayYear"
      :party-place-id="partyPlaceId"
      :phone="phone"
      :loading="isLoading"
      :failed="isError"
      @select="$emit('select', $event)"
    >
      <template #empty>
        <EmptyState title="No locations yet" description="Chart the lands, cities, and dungeons of your realm.">
          <template #icon><IconNavAtlas class="h-16 w-16" /></template>
          <template #action>
            <AppButton variant="primary" size="md" label="Add your first location" @click="handleNew" />
          </template>
        </EmptyState>
      </template>
    </AtlasPlacesList>
  </AtlasPlacesFrame>

  <PaywallModal v-model="showPaywall" resource="locations" />
</template>

<script setup lang="ts">
/**
 * The DM's places card of the Atlas (#1460, design 13 frames 01, 03 and 26): the tree of places, its search and the
 * New menu, or the notice boards. The frame and the list are shared with the player's card. Folding is asked of the
 * screen (`fold` / `unfold`), which knows whether both cards fit; picking a place is emitted too, because selection
 * lives in the URL.
 */
import { computed, toRef } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import TabBar, { type TabItem } from "@/components/common/controls/TabBar.vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import ListCreateButton from "@/components/common/list/ListCreateButton.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import NoticeBoardsList from "@/components/locations/NoticeBoardsList.vue";
import AtlasNewMenu from "@/components/locations/atlas/AtlasNewMenu.vue";
import AtlasPlacesFrame from "@/components/locations/atlas/AtlasPlacesFrame.vue";
import AtlasPlacesList from "@/components/locations/atlas/AtlasPlacesList.vue";
import { useCreateGate } from "@/composables/billing/useCreateGate";
import { useAtlasSearch } from "@/composables/locations/useAtlasSearch";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useBelow } from "@/composables/useBreakpoint";
import { IconNavAtlas } from "@/lib/icons";
import { atlasTabOf, placesCardWidth, type AtlasTab } from "@/lib/locations/atlasCards";
import { buildAtlasIndex } from "@/lib/locations/tree";
import { useCampaignStore } from "@/stores/campaign";
import { useLocationsUiStore } from "@/stores/ui/locations";

const { open } = defineProps<{ open: boolean }>();
const emit = defineEmits<{ select: [id: string]; fold: []; unfold: [] }>();

const TABS: TabItem<AtlasTab>[] = [
  { id: "places", label: "Places" },
  { id: "notice-boards", label: "Notice boards" },
];

/** Below `lg` the list is a full screen of one level at a time (frame 19); the tree is the wide screens'. */
const phone = useBelow("lg");
const locationsUi = useLocationsUiStore();
const route = useRoute();
const router = useRouter();
const campaignStore = useCampaignStore();
const { todayYear } = storeToRefs(campaignStore);
const partyPlaceId = computed(() => campaignStore.activeCampaign?.current_location_id ?? null);

const { data: locations, isLoading, isError } = useAllLocations();
const allLocations = computed(() => locations.value ?? []);
const index = computed(() => buildAtlasIndex(allLocations.value));
const { matches, textOnlyIds, firstMatchId } = useAtlasSearch(
  allLocations,
  toRef(() => locationsUi.locationsSearch),
  toRef(() => locationsUi.locationsFilterType),
);

const at = computed(() => {
  const loc = locationsUi.locationsSelectedId ? index.value.byId.get(locationsUi.locationsSelectedId) : undefined;
  return loc ? { id: loc.id, name: loc.name || "Unnamed Location" } : null;
});

function openFirstMatch() {
  const id = firstMatchId();
  if (id) emit("select", id);
}

// ── Tabs ────────────────────────────────────────────────────────────────────
const tab = computed(() => atlasTabOf(route.query));
function setTab(next: AtlasTab) {
  const { at: _at, edit: _edit, tab: _tab, ...rest } = route.query;
  router.replace({ query: next === "notice-boards" ? { ...rest, tab: next } : rest });
}
// The search slip can be pressed while the card shows the boards.
function unfoldPlaces() {
  if (tab.value !== "places") setTab("places");
  emit("unfold");
}

// ── Creating ────────────────────────────────────────────────────────────────
const { canCreate, showPaywall, handleNew, gateQuotaError } = useCreateGate("locations", "/locations/new");
function newInside(parentId: string) {
  if (!canCreate.value) {
    showPaywall.value = true;
    return;
  }
  // The table asks where it stands and what to call it (frame 25).
  locationsUi.atlasNewPlace = { parentId };
}
const width = computed(() => placesCardWidth(tab.value, locationsUi.atlasPlacesWidth));
</script>
