<template>
  <!-- Folded (#1460, design 13 frame 01): "Places · 250" and search. -->
  <div v-if="!open" data-slip class="flex w-max gap-1 rounded-md border border-border bg-card p-1">
    <AppButton
      variant="subtle"
      size="sm"
      :icon="IconList"
      :label="isLoading || isError ? 'Places' : `Places · ${allLocations.length}`"
      data-testid="atlas-places-unfold"
      @click="unfoldPlaces(false)"
    />
    <AppButton
      variant="subtle"
      size="icon-sm"
      :icon="IconSearch"
      aria-label="Search places"
      data-testid="atlas-places-search"
      @click="unfoldPlaces(true)"
    />
  </div>

  <!-- Open (frames 03 and 26). The torn paper never scrolls or clips; the body inside it does. -->
  <div v-else class="relative h-full w-full lg:w-(--places-w) lg:max-w-full" :style="{ '--places-w': `${width}px` }">
    <!-- Frame 19: on a phone the list is a full-bleed page, not a torn card. -->
    <div class="h-full bg-card" :class="!phone && 'torn rounded-lg border border-border'" :data-unbounded="phone || undefined">
      <div class="flex flex-col" :class="phone ? 'h-full' : 'mx-1.5 my-[0.4375rem] h-[calc(100%-0.875rem)]'">
        <div class="flex shrink-0 flex-col gap-2 px-2.5 pt-2.5 pb-2">
          <div class="flex items-center gap-1.5">
            <h1 class="text-heading-sm font-bold text-foreground">Atlas</h1>
            <ManualHelpLink :page="tab === 'places' ? 'atlas-locations' : 'atlas-notice-boards'" />
            <span class="flex-1" />
            <AtlasNewMenu
              v-if="tab === 'places'"
              :at="at"
              :gate-quota-error="gateQuotaError"
              @place-inside="newInside"
              @place-anywhere="handleNew"
            />
            <ListCreateButton v-else label="New Notice Board" mobile-label="Board" @click="router.push('/notice-boards/new')" />
            <AppButton
              variant="subtle"
              size="icon-sm"
              :icon="phone ? IconClose : IconChevronLeft"
              :class="phone && 'size-11'"
              :tooltip="phone ? 'Close places' : 'Fold places'"
              :aria-label="phone ? 'Close places' : 'Fold places'"
              @click="$emit('fold')"
            />
          </div>
          <TabBar :tabs="TABS" :model-value="tab" wrapper-class="[&>button]:flex-1 [&>button]:justify-center" @update:model-value="setTab" />
          <div v-if="tab === 'places'" ref="searchRow" class="flex items-center gap-1.5">
            <ListSearchInput
              v-model="locationsUi.locationsSearch"
              :inline="false"
              class="min-w-0 flex-1"
              :placeholder="phone && allLocations.length ? `Search ${allLocations.length} places` : 'Search places'"
              @keydown.enter="openFirstMatch"
            />
            <AppSelect v-model="locationsUi.locationsFilterType" size="md" :block="false" aria-label="Location type filter">
              <option v-for="option in TYPE_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </AppSelect>
            <AppButton
              v-if="locationsUi.locationsHasActiveFilters"
              variant="subtle"
              size="body"
              label="Clear"
              @click="locationsUi.resetLocationsFilters()"
            />
          </div>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto border-t border-border px-2.5 pt-2">
          <NoticeBoardsList v-if="tab === 'notice-boards'" in-card />
          <div v-else-if="isLoading" role="status" class="flex flex-col gap-2">
            <span class="sr-only">Loading…</span>
            <div v-for="row in TREE_SKELETON" :key="row.id" class="flex items-center gap-2" :class="row.indent">
              <SkeletonBlock class="size-4 shrink-0 rounded" />
              <SkeletonBlock class="h-4" :class="row.width" />
            </div>
          </div>
          <p v-else-if="isError" role="alert" class="py-8 text-center text-body text-muted-foreground italic">
            Your places could not be read. Reload the Atlas.
          </p>
          <EmptyState
            v-else-if="!allLocations.length"
            title="No locations yet"
            description="Chart the lands, cities, and dungeons of your realm."
          >
            <template #icon><IconNavAtlas class="h-16 w-16" /></template>
            <template #action>
              <AppButton variant="primary" size="md" label="Add your first location" @click="handleNew" />
            </template>
          </EmptyState>
          <template v-else>
            <AtlasPhoneList
              v-if="phone"
              :index="index"
              :selected-id="selectedId"
              :matches="matches"
              :text-only-ids="textOnlyIds"
              :is-filtered="locationsUi.locationsHasActiveFilters"
              :total-count="allLocations.length"
              :today-year="todayYear"
              :party-place-id="partyPlaceId"
              @select="$emit('select', $event)"
            />
            <AtlasRecentPlaces
              v-if="!locationsUi.locationsHasActiveFilters && recentIds.length"
              :index="index"
              :ids="recentIds"
              :class="phone ? 'mt-2 border-t border-border pt-2 pb-2' : 'mb-1.5 border-b border-border pb-1.5'"
              @select="$emit('select', $event)"
            />
            <AtlasTree
              v-if="!phone"
              :index="index"
              :expanded="locationsUi.locationsExpanded"
              :selected-id="selectedId"
              :matches="matches"
              :text-only-ids="textOnlyIds"
              :is-filtered="locationsUi.locationsHasActiveFilters"
              :total-count="allLocations.length"
              :today-year="todayYear"
              :party-place-id="partyPlaceId"
              @select="$emit('select', $event)"
              @toggle="toggle"
              @collapse-all="locationsUi.collapseAllLocations()"
            />
          </template>
        </div>
      </div>
    </div>

    <!-- Drag, arrow keys, double click for the usual width. Places only: the boards have a set width. -->
    <div
      v-if="tab === 'places'"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize places card"
      :aria-valuenow="locationsUi.atlasPlacesWidth"
      :aria-valuemin="PLACES_CARD_WIDTH.min"
      :aria-valuemax="PLACES_CARD_WIDTH.max"
      tabindex="0"
      class="group absolute inset-y-0 -right-1.5 z-10 hidden w-3 cursor-col-resize justify-center outline-none lg:flex"
      @pointerdown="startDrag"
      @dblclick="locationsUi.atlasPlacesWidth = PLACES_CARD_WIDTH.initial"
      @keydown.left.prevent="locationsUi.atlasPlacesWidth -= WIDTH_STEP"
      @keydown.right.prevent="locationsUi.atlasPlacesWidth += WIDTH_STEP"
    >
      <span
        class="h-full w-0.5 transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary"
        :class="dragging ? 'bg-primary' : 'bg-transparent'"
      />
    </div>
  </div>

  <PaywallModal v-model="showPaywall" resource="locations" />
</template>

<script setup lang="ts">
/**
 * The places card of the Atlas (#1460, design 13 frames 01, 03 and 26): the tree of places, its search and the
 * New menu, or the notice boards. Folding is asked of the screen (`fold` / `unfold`), which knows whether both
 * cards fit; picking a place is emitted too, because selection lives in the URL.
 */
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import TabBar, { type TabItem } from "@/components/common/controls/TabBar.vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import ListCreateButton from "@/components/common/list/ListCreateButton.vue";
import ListSearchInput from "@/components/common/list/ListSearchInput.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import NoticeBoardsList from "@/components/locations/NoticeBoardsList.vue";
import AtlasPhoneList from "@/components/locations/atlas/AtlasPhoneList.vue";
import AtlasNewMenu from "@/components/locations/atlas/AtlasNewMenu.vue";
import AtlasRecentPlaces from "@/components/locations/atlas/AtlasRecentPlaces.vue";
import AtlasTree from "@/components/locations/atlas/AtlasTree.vue";
import { useCreateGate } from "@/composables/billing/useCreateGate";
import { useAtlasSearch } from "@/composables/locations/useAtlasSearch";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useBarCreate } from "@/composables/useBarCreate";
import { useBelow } from "@/composables/useBreakpoint";
import { IconChevronLeft, IconClose, IconList, IconNavAtlas, IconSearch } from "@/lib/icons";
import { atlasTabOf, placesCardWidth, type AtlasTab } from "@/lib/locations/atlasCards";
import { buildAtlasIndex, loneBranchChain } from "@/lib/locations/tree";
import { useCampaignStore } from "@/stores/campaign";
import { PLACES_CARD_WIDTH, useLocationsUiStore } from "@/stores/ui/locations";
import { LOCATION_TYPE_LABELS } from "@/types/location.types";

const { open } = defineProps<{ open: boolean }>();
const emit = defineEmits<{ select: [id: string]; fold: []; unfold: [] }>();

const RECENT_SHOWN = 3;
const WIDTH_STEP = 24;
const TABS: TabItem<AtlasTab>[] = [
  { id: "places", label: "Places" },
  { id: "notice-boards", label: "Notice boards" },
];
const TYPE_OPTIONS = [
  { value: "all", label: "All types" },
  ...Object.entries(LOCATION_TYPE_LABELS).map(([value, label]) => ({ value, label })),
];
// Shape of a half-open tree for the loading placeholder. Literal classes so Tailwind generates them.
const TREE_SKELETON = [
  { id: 1, indent: "", width: "w-1/2" },
  { id: 2, indent: "pl-5", width: "w-2/5" },
  { id: 3, indent: "pl-10", width: "w-1/3" },
  { id: 4, indent: "pl-10", width: "w-2/5" },
  { id: 5, indent: "pl-5", width: "w-1/2" },
  { id: 6, indent: "", width: "w-3/5" },
  { id: 7, indent: "pl-5", width: "w-1/3" },
  { id: 8, indent: "pl-5", width: "w-2/5" },
] as const;

/** Below `lg` the list is a full screen of one level at a time (frame 19); the tree is the wide screens'. */
const phone = useBelow("lg");
const locationsUi = useLocationsUiStore();
const route = useRoute();
const router = useRouter();
const campaignStore = useCampaignStore();
const { todayYear, activeCampaignId } = storeToRefs(campaignStore);
const partyPlaceId = computed(() => campaignStore.activeCampaign?.current_location_id ?? null);

const { data: locations, isLoading, isError } = useAllLocations();
const allLocations = computed(() => locations.value ?? []);
const index = computed(() => buildAtlasIndex(allLocations.value));
const { matches, textOnlyIds, firstMatchId } = useAtlasSearch(allLocations);

const selectedId = computed(() => locationsUi.locationsSelectedId);
const at = computed(() => {
  const loc = selectedId.value ? index.value.byId.get(selectedId.value) : undefined;
  return loc ? { id: loc.id, name: loc.name || "Unnamed Location" } : null;
});

/** The places opened before this one, still there, newest first. */
const recentIds = computed(() => {
  const campaignId = activeCampaignId.value;
  if (!campaignId) return [];
  return (locationsUi.locationsRecent[campaignId]?.ids ?? [])
    .filter((id) => id !== selectedId.value && index.value.byId.has(id))
    .slice(0, RECENT_SHOWN);
});

/** Opening a branch opens the lone branches inside it; closing closes only itself. */
function toggle(id: string) {
  const opening = !locationsUi.locationsExpanded.has(id);
  locationsUi.toggleLocationExpanded(id);
  if (opening) locationsUi.revealLocationPath(loneBranchChain(index.value, id));
}

function openFirstMatch(event: KeyboardEvent) {
  // An Enter that only commits an IME composition is still part of typing.
  if (event.isComposing) return;
  const id = firstMatchId();
  if (id) emit("select", id);
}

// ── Tabs ────────────────────────────────────────────────────────────────────
const tab = computed(() => atlasTabOf(route.query));
function setTab(next: AtlasTab) {
  const { at: _at, edit: _edit, tab: _tab, ...rest } = route.query;
  router.replace({ query: next === "notice-boards" ? { ...rest, tab: next } : rest });
}
// A link to the boards must show them, not a folded card.
watch(
  tab,
  (next) => {
    if (next === "notice-boards" && !open) emit("unfold");
  },
  { immediate: true },
);

// ── Unfolding ───────────────────────────────────────────────────────────────
const searchRow = useTemplateRef<HTMLElement>("searchRow");
const focusSearchOnOpen = ref(false);
function unfoldPlaces(focusSearch: boolean) {
  focusSearchOnOpen.value = focusSearch;
  if (tab.value !== "places") setTab("places");
  emit("unfold");
}
watch(
  () => open && tab.value === "places",
  async (shown) => {
    if (!shown || !focusSearchOnOpen.value) return;
    focusSearchOnOpen.value = false;
    await nextTick();
    searchRow.value?.querySelector("input")?.focus();
  },
);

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
// The DM bottom bar's "+" creates what the card is showing, folded or not.
useBarCreate(() =>
  tab.value === "places"
    ? { label: "New Location", run: handleNew, quick: "location" }
    : { label: "New Notice Board", run: () => router.push("/notice-boards/new") },
);

// ── Width ───────────────────────────────────────────────────────────────────
const width = computed(() => placesCardWidth(tab.value, locationsUi.atlasPlacesWidth));
const dragging = ref(false);
let dragStartX = 0;
let dragStartW = 0;
function onDragMove(e: PointerEvent) {
  locationsUi.atlasPlacesWidth = Math.round(dragStartW + e.clientX - dragStartX);
}
function stopDrag() {
  dragging.value = false;
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", stopDrag);
  document.body.style.removeProperty("cursor");
  document.body.style.removeProperty("user-select");
}
function startDrag(e: PointerEvent) {
  if (e.button !== 0) return;
  e.preventDefault();
  dragging.value = true;
  dragStartX = e.clientX;
  dragStartW = locationsUi.atlasPlacesWidth;
  // Keep the resize cursor and stop text selection while the pointer is anywhere on the page.
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", stopDrag);
}
onBeforeUnmount(stopDrag);
</script>
