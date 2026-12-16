<template>
  <ListPageLayout
    title="Atlas"
    description="Continents, cities, dungeons, and every place in between"
  >
    <template #title-suffix>
      <ManualHelpLink :page="activeTab === 'places' ? 'atlas-locations' : 'atlas-notice-boards'" />
    </template>

    <template #actions>
      <template v-if="activeTab === 'places'">
        <!-- Setting up the Atlas is rare, so on a narrow header (a phone, or a laptop with the side dock open) the two
             Populate actions fold into one menu rather than wrapping the row. -->
        <div class="hidden items-center gap-2 @3xl/header:flex">
          <ListActionButton
            :icon="IconFaction"
            :loading="planarMutation.isPending.value"
            :label="planarMutation.isPending.value ? 'Populating…' : 'Populate Planes'"
            tooltip="Add the planes of existence as places"
            :disabled="planarMutation.isPending.value"
            @click="handlePopulatePlanes"
          />
          <ListActionButton
            :icon="IconPopulate"
            :loading="populateMutation.isPending.value"
            :label="populateMutation.isPending.value ? 'Populating…' : 'Populate Setting'"
            tooltip="Add the well-known places of your campaign's setting"
            :disabled="populateMutation.isPending.value"
            @click="handlePopulate"
          />
        </div>
        <div class="@3xl/header:hidden">
          <OverflowMenu
            label="Populate the Atlas"
            :text="populating ? 'Populating…' : 'Populate'"
            variant="outline"
            size="md"
            :disabled="populating"
            :items="POPULATE_ITEMS"
            data-testid="populate-menu"
            @select="onPopulate"
          />
        </div>
        <ListActionButton
          v-if="canGenerate"
          :icon="IconGenerate"
          label="Generate"
          @click="openGenerator('location')"
        />
        <template v-else>
          <ListActionButton
            :icon="IconNavHearth"
            label="Tavern"
            mobile-label="Tavern"
            tooltip="Roll a tavern from tables"
            data-testid="roll-tavern"
            @click="rollPlace('tavern')"
          />
          <ListActionButton
            :icon="IconCoins"
            label="Shop"
            mobile-label="Shop"
            tooltip="Roll a shop from tables"
            data-testid="roll-shop"
            @click="rollPlace('shop')"
          />
        </template>
        <ListCreateButton
          label="New Location"
          quick="location"
          mobile-label="Location"
          @click="handleNew"
        />
      </template>
      <template v-else>
        <ListCreateButton label="New Notice Board" mobile-label="Board" @click="router.push('/notice-boards/new')" />
        <ListLayoutToggle v-model="boardsLayout" />
      </template>
    </template>

    <template #filters>
      <SegmentedControl :model-value="activeTab" :options="TABS" size="sm" class="mb-3" @update:model-value="setTab" />
      <ListFilterBar
        v-if="activeTab === 'places'"
        :has-active-filters="locationsUi.locationsHasActiveFilters"
        @clear="locationsUi.resetLocationsFilters()"
      >
        <ListSearchInput
          v-model="locationsUi.locationsSearch"
          placeholder="Search locations…"
          @keydown.enter="openFirstMatch"
        />
        <ListFilterSelect v-model="locationsUi.locationsFilterType" aria-label="Location type filter">
          <option v-for="opt in TYPE_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </ListFilterSelect>
      </ListFilterBar>
    </template>

    <AtlasExplorer v-if="activeTab === 'places'" ref="explorer" />
    <NoticeBoardsList v-else />
  </ListPageLayout>

  <PaywallModal v-model="showPaywall" resource="locations" />
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "@/composables/useToast";
import { pluralizeCount } from "@/lib/utils";
import { IconCoins, IconFaction, IconGenerate, IconNavHearth, IconPopulate } from '@/lib/icons';
import ListPageLayout from "@/components/common/list/ListPageLayout.vue";
import ListActionButton from "@/components/common/list/ListActionButton.vue";
import OverflowMenu from "@/components/common/overlays/OverflowMenu.vue";
import ListCreateButton from "@/components/common/list/ListCreateButton.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import ListLayoutToggle from "@/components/common/list/ListLayoutToggle.vue";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import NoticeBoardsList from "@/components/locations/NoticeBoardsList.vue";
import { useListLayout } from "@/composables/useListLayout";
import ListFilterBar from "@/components/common/list/ListFilterBar.vue";
import ListFilterSelect from "@/components/common/list/ListFilterSelect.vue";
import ListSearchInput from "@/components/common/list/ListSearchInput.vue";
import AtlasExplorer from "@/components/locations/atlas/AtlasExplorer.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import { useCreateGate } from "@/composables/billing/useCreateGate";
import { usePopulateLocations, usePopulatePlanarLocations } from "@/composables/locations/useLocations";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import { useLocationsUiStore } from "@/stores/ui/locations";
import { useCampaignStore } from "@/stores/campaign";
import { LOCATION_TYPE_LABELS } from "@/types/location.types";

const { open: openGenerator } = useOpenGenerator();
const locationsUi = useLocationsUiStore();
const campaignStore = useCampaignStore();
const canGenerate = computed(() => campaignStore.canGenerate);

/** Below Everything: a tavern or shop rolled from tables, placed where the Atlas has a place selected. */
function rollPlace(kind: "tavern" | "shop") {
  const at = locationsUi.locationsSelectedId;
  openGenerator(kind, at ? { inputs: { parent_id: at } } : {});
}
const { showPaywall, handleNew, gateQuotaError } = useCreateGate("locations", "/locations/new");

// Places | Notice boards (frame Craft.png card 3). A place in the address always wins, so a place link
// or the /locations/:id redirect never lands on the boards; opening the boards tab drops the place.
const route = useRoute();
const router = useRouter();
type AtlasTab = "places" | "notice-boards";
const TABS: SegmentedOption<AtlasTab>[] = [
  { value: "places", label: "Places" },
  { value: "notice-boards", label: "Notice boards" },
];
const activeTab = computed<AtlasTab>(() =>
  !route.query.at && route.query.tab === "notice-boards" ? "notice-boards" : "places",
);
function setTab(tab: AtlasTab) {
  const { at: _at, edit: _edit, tab: _tab, ...rest } = route.query;
  router.replace({ query: tab === "notice-boards" ? { ...rest, tab } : rest });
}
const boardsLayout = useListLayout("notice-boards", "grid");

const explorer = useTemplateRef("explorer");
function openFirstMatch(event: KeyboardEvent) {
  // An Enter that only commits an IME composition is still part of typing.
  if (!event.isComposing) explorer.value?.openFirstMatch();
}

const TYPE_OPTIONS = [
  { value: "all", label: "All" },
  ...Object.entries(LOCATION_TYPE_LABELS).map(([value, label]) => ({ value, label })),
];

// The outcome of a populate is a toast, not the button's label: below `sm` a
// list action collapses to its icon, so a result written into the label
// ("Already up to date", "Added 12 locations", an error) was invisible on a
// phone and the button looked like it did nothing (27 Sep 2026).
const toast = useToast();

const populateMutation = usePopulateLocations();

const populating = computed(() => populateMutation.isPending.value || planarMutation.isPending.value);
const POPULATE_ITEMS = [
  { key: "planes", label: "Populate Planes" },
  { key: "setting", label: "Populate Setting" },
] as const;
function onPopulate(key: string) {
  if (key === "planes") void handlePopulatePlanes();
  else if (key === "setting") void handlePopulate();
}

async function handlePopulate() {
  try {
    const count = await populateMutation.mutateAsync();
    if (count === 0) toast.info("Every place from your setting is already in the Atlas.");
    else toast.success(`Added ${pluralizeCount(count, "place", "places")} from your setting.`);
  } catch (e) {
    if (gateQuotaError(e)) return; // free-tier cap hit → show paywall, not a raw error
    toast.error(toast.fromError(e, "The setting's places could not be added."));
  }
}

const planarMutation = usePopulatePlanarLocations();

async function handlePopulatePlanes() {
  try {
    const count = await planarMutation.mutateAsync();
    if (count === 0) toast.info("Every plane of existence is already in the Atlas.");
    else toast.success(`Added ${pluralizeCount(count, "plane", "planes")}.`);
  } catch (e) {
    if (gateQuotaError(e)) return; // free-tier cap hit → show paywall, not a raw error
    toast.error(toast.fromError(e, "The planes could not be added."));
  }
}
</script>
