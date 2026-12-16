<template>
  <!-- ══ Desktop (≥md): existing ListPageLayout chrome — unchanged ══════════ -->
  <ListPageLayout
    v-if="showList && !isMobile"
    title="NPC Tracker"
    description="The denizens of your realm: allies, enemies, and unknowns"
  >
    <template #title-suffix>
      <ManualHelpLink page="npc-tracker-overview" />
    </template>

    <template #actions>
      <ListActionButton :icon="IconLayers" label="Sets" to="/npcs/sets" />
      <ListActionButton :icon="IconNetwork" label="Web" to="/web" />
      <ListActionButton
        v-if="hasSetting"
        :icon="IconPopulate"
        :loading="populateMutation.isPending.value"
        :label="populateStatusLabel"
        :disabled="populateMutation.isPending.value"
        @click="handlePopulate"
      />
      <ListActionButton
        v-if="canGenerate"
        :icon="IconGenerate"
        label="Generate"
        @click="open('npc')"
      />
      <ListActionButton
        v-else
        :icon="IconDiceRoll"
        label="Roll"
        tooltip="Roll an NPC from tables"
        data-testid="npc-roll"
        @click="open('npc')"
      />
      <ListActionButton
        :active="npcListRef?.selecting ?? false"
        :icon="IconCheck"
        label="Select"
        @click="npcListRef?.toggleSelectMode()"
      />
      <ListCreateButton
        label="New NPC"
        mobile-label="NPC"
        @click="handleNew"
      />
      <ListLayoutToggle v-model="layout" />
    </template>

    <template #filters>
      <ListFilterBar
        :has-active-filters="hasActiveFilters"
        @clear="clearFilters"
      >
        <!-- Row 1: search (full width) -->
        <template #above>
          <ListSearchInput
            v-model="search"
            placeholder="Search NPCs…"
            :inline="false"
          />
        </template>

        <!-- Row 2: filters + sort (rendered inside the flex-wrap row) -->
        <ListFilterGroup
          v-model="statusFilter"
          :options="STATUS_OPTIONS"
          aria-label="Status filter"
        />
        <ListFilterGroup
          v-model="relFilter"
          :options="REL_OPTIONS"
          aria-label="Relationship filter"
        />

        <EntityCombobox
          :model-value="locationFilter"
          :options="locationOptions"
          placeholder="All locations"
          class="flex-1 min-w-36"
          @update:model-value="locationFilter = $event"
        >
          <template #option="{ opt }">
            <span :style="{ paddingLeft: `${(opt as LocationOption).depth * 0.75}rem` }">{{ opt.name }}</span>
          </template>
        </EntityCombobox>

        <EntityCombobox
          :model-value="partyMemberFilter"
          :options="partyOptions"
          placeholder="Connected to…"
          class="flex-1 min-w-36"
          @update:model-value="partyMemberFilter = $event"
        />

        <!-- The sort ends the row, as on every list. -->
        <SortControl v-model:sort-by="sortBy" v-model:sort-dir="sortDir" :options="SORT_OPTIONS" class="ml-auto" />
      </ListFilterBar>
    </template>

    <SortFamilyLinksNotice class="mb-4" />
    <NpcList
      ref="npcListRef"
      :search="search"
      :status-filter="statusFilter"
      :rel-filter="relFilter"
      :location-filter="locationFilter"
      :party-member-filter="partyMemberFilter"
      :sort-by="sortBy"
      :sort-dir="sortDir"
    />
  </ListPageLayout>

  <!-- ══ Mobile (<md): purpose-built list chrome ═══════════════════════════ -->
  <div v-else-if="showList" class="flex h-full flex-col">
    <div class="shrink-0 px-4 pt-3">
      <!-- Search row: search input + Filters button + overflow ⋮ -->
      <div class="flex items-center gap-2">
        <div class="relative min-w-0 flex-1">
          <IconSearch
            class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <AppInput
            v-model="search"
            type="search"
            inputmode="search"
            tone="card"
            size="body"
            shape="pill"
            placeholder="Search NPCs…"
            class="h-11 pl-9 pr-9"
          />
          <AppButton
            v-if="search"
            variant="ghost"
            size="icon-xs"
            shape="pill"
            icon-size="md"
            :icon="IconClose"
            aria-label="Clear search"
            class="absolute right-2 top-1/2 -translate-y-1/2"
            @click="search = ''"
          />
        </div>

        <button
          type="button"
          class="relative flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-foreground"
          aria-label="Filters"
          @click="filtersOpen = true"
        >
          <IconFilter class="size-5" />
          <span
            v-if="activeFilterCount"
            class="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-label font-bold text-primary-foreground"
          >
            {{ activeFilterCount }}
          </span>
        </button>

        <button
          type="button"
          class="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-foreground"
          aria-label="More actions"
          @click="overflowOpen = true"
        >
          <!-- Vertical ⋮ — no kebab glyph in the icon set, so render inline -->
          <svg class="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="12" cy="5" r="1.6" />
            <circle cx="12" cy="12" r="1.6" />
            <circle cx="12" cy="19" r="1.6" />
          </svg>
        </button>
        <ListLayoutToggle v-model="layout" />
      </div>

      <!-- Active-filter chips (wrap, no horizontal scroll) -->
      <div v-if="activeChips.length" class="mt-2 flex flex-wrap items-center gap-1.5">
        <AppButton
          v-for="chip in activeChips"
          :key="chip.key"
          variant="outline"
          surface="card"
          size="caption"
          shape="pill"
          @click="chip.clear()"
        >
          {{ chip.label }}
          <IconClose class="size-3 text-muted-foreground" />
        </AppButton>
        <AppButton variant="link" size="inline" label="Clear all" @click="clearFilters" />
      </div>
    </div>

    <!-- List body (scrolls). The docked DM bottom nav owns the create "+"
         (Prep mode), so this view no longer has its own bottom New bar.
         The shell's <main> already reserves space for the docked bar. -->
    <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-3 pt-1">
      <SortFamilyLinksNotice class="mb-3" />
      <NpcList
        ref="npcListRef"
        :search="search"
        :status-filter="statusFilter"
        :rel-filter="relFilter"
        :location-filter="locationFilter"
        :party-member-filter="partyMemberFilter"
        :sort-by="sortBy"
        :sort-dir="sortDir"
      />
    </div>

    <!-- Filters bottom sheet -->
    <MobileSheet v-model:open="filtersOpen" title="Filter NPCs">
      <div class="flex flex-col gap-4 py-1">
        <div>
          <p class="mb-1.5 text-label-lg font-semibold text-muted-foreground">Status</p>
          <ListFilterGroup v-model="statusFilter" :options="STATUS_OPTIONS" aria-label="Status filter" />
        </div>
        <div>
          <p class="mb-1.5 text-label-lg font-semibold text-muted-foreground">Relationship</p>
          <NpcRelationshipFilter v-model="relFilter" />
        </div>
        <div>
          <p class="mb-1.5 text-label-lg font-semibold text-muted-foreground">Location</p>
          <EntityCombobox
            :model-value="locationFilter"
            :options="locationOptions"
            placeholder="All locations"
            class="w-full"
            @update:model-value="locationFilter = $event"
          >
            <template #option="{ opt }">
              <span :style="{ paddingLeft: `${(opt as LocationOption).depth * 0.75}rem` }">{{ opt.name }}</span>
            </template>
          </EntityCombobox>
        </div>
        <div>
          <p class="mb-1.5 text-label-lg font-semibold text-muted-foreground">Connected to</p>
          <EntityCombobox
            :model-value="partyMemberFilter"
            :options="partyOptions"
            placeholder="Connected to…"
            class="w-full"
            @update:model-value="partyMemberFilter = $event"
          />
        </div>
        <div>
          <p class="mb-1.5 text-label-lg font-semibold text-muted-foreground">Sort by</p>
          <SortControl v-model:sort-by="sortBy" v-model:sort-dir="sortDir" :options="SORT_OPTIONS" />
        </div>
      </div>

      <template #footer>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="h-11 flex-1 rounded-xl border border-border bg-card text-heading-sm font-semibold text-muted-foreground"
            @click="clearFilters"
          >
            Clear all
          </button>
          <button
            type="button"
            class="h-11 flex-1 rounded-xl bg-primary text-heading-sm font-semibold text-primary-foreground"
            @click="filtersOpen = false"
          >
            Show {{ matchCount }}
          </button>
        </div>
      </template>
    </MobileSheet>

    <!-- Overflow ⋮ sheet -->
    <MobileSheet v-model:open="overflowOpen" title="More">
      <div class="flex flex-col gap-1 py-1">
        <AppButton
          variant="menu"
          size="body"
          block
          to="/npcs/sets"
          label="Sets"
          @click="overflowOpen = false"
        >
          <template #icon><IconLayers class="size-5 shrink-0 text-muted-foreground" /></template>
        </AppButton>
        <AppButton
          variant="menu"
          size="body"
          block
          to="/web"
          label="Web"
          @click="overflowOpen = false"
        >
          <template #icon><IconNetwork class="size-5 shrink-0 text-muted-foreground" /></template>
        </AppButton>
        <AppButton
          variant="menu"
          size="body"
          block
          v-if="canGenerate"
          label="Generate"
          @click="overflowOpen = false; open('npc')"
        >
          <template #icon><IconGenerate class="size-5 shrink-0 text-muted-foreground" /></template>
        </AppButton>
        <AppButton
          v-else
          variant="menu"
          size="body"
          block
          label="Roll"
          data-testid="npc-roll-menu"
          @click="overflowOpen = false; open('npc')"
        >
          <template #icon><IconDiceRoll class="size-5 shrink-0 text-muted-foreground" /></template>
        </AppButton>
        <AppButton
          v-if="hasSetting"
          variant="menu"
          size="body"
          block
          :disabled="populateMutation.isPending.value"
          :label="populateStatusLabel"
          @click="overflowOpen = false; handlePopulate()"
        >
          <template #icon>
            <span v-if="populateMutation.isPending.value" class="grid size-5 shrink-0 place-items-center"><BannerLoader class="h-full" /></span>
            <IconPopulate v-else class="size-5 shrink-0 text-muted-foreground" />
          </template>
        </AppButton>
        <AppButton
          variant="menu"
          size="body"
          block
          :label="npcListRef?.selecting ? 'Cancel selection' : 'Select NPCs'"
          @click="overflowOpen = false; npcListRef?.toggleSelectMode()"
        >
          <template #icon><IconCheck class="size-5 shrink-0 text-muted-foreground" /></template>
        </AppButton>
      </div>
    </MobileSheet>
  </div>

  <PaywallModal v-model="showPaywall" resource="npcs" />

  <!--
    The detail route for one NPC. On tablet and up it is a modal teleported over
    the grid above, which is why the grid is still rendered alongside it; on a
    phone, and in edit mode at any width, it takes the screen and the branches
    above render nothing. `useDetailModal` owns that decision for both halves.
  -->
  <RouterView />
</template>

<script setup lang="ts">
import BannerLoader from "@/components/brand/BannerLoader.vue";
import { ref, computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import { kinCardInputs } from "@/lib/npcGenerator/kinPrompt";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useBarCreate } from "@/composables/useBarCreate";
import type { NpcStatus, NpcRelationship } from "@/types/npc.types";
import {
  IconCheck,
  IconClose,
  IconDiceRoll,
  IconGenerate,
  IconLayers,
  IconNetwork,
  IconPopulate,
  IconSearch,
  IconSettings,
} from '@/lib/icons';
import ListLayoutToggle from "@/components/common/list/ListLayoutToggle.vue";
import { useListLayout } from "@/composables/useListLayout";
import ListPageLayout from "@/components/common/list/ListPageLayout.vue";
import ListActionButton from "@/components/common/list/ListActionButton.vue";
import ListCreateButton from "@/components/common/list/ListCreateButton.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import ListFilterBar from "@/components/common/list/ListFilterBar.vue";
import ListFilterGroup from "@/components/common/list/ListFilterGroup.vue";
import ListSearchInput from "@/components/common/list/ListSearchInput.vue";
import MobileSheet from "@/components/common/overlays/MobileSheet.vue";
import NpcRelationshipFilter from "@/components/npcs/NpcRelationshipFilter.vue";
import NpcList from "@/components/npcs/NpcList.vue";
import SortControl from "@/components/common/controls/SortControl.vue";
import { directionLabel, type SortOption } from "@/lib/sortOptions";
import SortFamilyLinksNotice from "@/components/kinship/SortFamilyLinksNotice.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import { useLocationTree } from "@/composables/locations/useLocations";
import { useParty } from "@/composables/party/useParty";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { useNpcsUiStore } from "@/stores/ui/npcs";
import { useCampaignStore } from "@/stores/campaign";
import { getSetting } from "@/settings/index";
import { usePopulateSettingNpcs } from "@/composables/npcs/useNpcs";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import { useCreateGate } from "@/composables/billing/useCreateGate";
import { useDetailModal } from "@/composables/useDetailModal";

// IconSettings (sliders) reads as "filters". The overflow ⋮ has no kebab glyph
// in the icon set, so it is rendered as an inline SVG in the template.
const IconFilter = IconSettings;

type LocationOption = { id: string; name: string; depth: number };

const npcsUi = useNpcsUiStore();

// /npcs?kin=...&of=... is the "Add relative" link: the NPC card opens in the Familiar with the relative filled in, and
// the query is consumed once, so a reload does not open it again.
const route = useRoute();
const router = useRouter();
const { open } = useOpenGenerator();
watch(
  () => route.query.kin,
  (kin) => {
    if (typeof kin !== "string") return;
    const inputs = kinCardInputs(route.query);
    if (inputs) open("npc", { inputs });
    const { kin: _k, of: _o, also: _a, ...rest } = route.query;
    void router.replace({ query: rest });
  },
  { immediate: true },
);
const campaign = useCampaignStore();
const canGenerate = computed(() => campaign.canGenerate);
const { showPaywall, handleNew, gateQuotaError } = useCreateGate("npcs", "/npcs/new");
const isMobile = useIsMobile();
const layout = useListLayout("npcs", "grid");

// False only while the nested detail route has taken the whole screen. An open
// modal keeps this true, which is what leaves the grid — and its scroll position
// and revealed page — untouched underneath.
const { showList } = useDetailModal("/npcs");
// The phone layout has no header "New NPC"; the bottom bar's "+" is its create.
useBarCreate(() => (isMobile.value && showList.value ? { label: "New NPC", run: handleNew } : null));

const filtersOpen = ref(false);
const overflowOpen = ref(false);
const npcListRef = ref<InstanceType<typeof NpcList> | null>(null);
const { locationOptions, getDescendantIds } = useLocationTree();
const { data: party } = useParty();
const { data: npcs } = useNpcs();

const hasSetting = computed(() => !!getSetting(campaign.activeCampaign?.calendar_id ?? ""));

const populateMutation = usePopulateSettingNpcs();
const populateStatus = ref<"idle" | "done" | "uptodate">("idle");
const populatedCount = ref(0);
const populateError = ref<string | null>(null);

const populateStatusLabel = computed(() => {
  if (populateMutation.isPending.value) return "Populating…";
  if (populateError.value) return `Error: ${populateError.value}`;
  if (populateStatus.value === "done") return `Added ${populatedCount.value} NPC${populatedCount.value !== 1 ? "s" : ""}`;
  if (populateStatus.value === "uptodate") return "Already up to date";
  return "Populate Setting";
});

async function handlePopulate() {
  populateStatus.value = "idle";
  populateError.value = null;
  try {
    const count = await populateMutation.mutateAsync();
    populatedCount.value = count;
    populateStatus.value = count === 0 ? "uptodate" : "done";
  } catch (e) {
    if (gateQuotaError(e)) return; // free-tier cap hit → show paywall, not a raw error
    populateError.value = e instanceof Error ? e.message : "Unknown error";
  }
}

const STATUS_OPTIONS = [
  { value: "all", label: "All" },
  { value: "alive", label: "Alive" },
  { value: "dead", label: "Dead" },
  { value: "missing", label: "Missing" },
  { value: "unknown", label: "?" },
] as const satisfies ReadonlyArray<{ value: NpcStatus | "all"; label: string }>;

const REL_OPTIONS = [
  { value: "all", label: "All" },
  { value: "helpful", label: "Helpful" },
  { value: "friendly", label: "Friendly" },
  { value: "indifferent", label: "Indifferent" },
  { value: "unfriendly", label: "Unfriendly" },
  { value: "hostile", label: "Hostile" },
  { value: "unknown", label: "Unknown" },
] as const satisfies ReadonlyArray<{ value: NpcRelationship | "all"; label: string }>;

// Location follows the Atlas's tree, which has no reverse; a name runs both ways.
const SORT_OPTIONS = [
  { value: "location", label: "Location", order: "fixed" },
  { value: "name", label: "Name", order: "text" },
] as const satisfies readonly SortOption<"name" | "location">[];

const search = computed({ get: () => npcsUi.npcsSearchQuery, set: (v) => { npcsUi.npcsSearchQuery = v; } });
const statusFilter = computed({ get: () => npcsUi.npcsFilterStatus, set: (v: NpcStatus | "all") => { npcsUi.npcsFilterStatus = v; } });
const relFilter = computed({ get: () => npcsUi.npcsFilterRelationship, set: (v: NpcRelationship | "all") => { npcsUi.npcsFilterRelationship = v; } });
const locationFilter = computed({ get: () => npcsUi.npcsFilterLocation, set: (v) => { npcsUi.npcsFilterLocation = v; } });
const partyMemberFilter = computed({ get: () => npcsUi.npcsFilterPartyMember, set: (v) => { npcsUi.npcsFilterPartyMember = v; } });
const sortBy = computed({ get: () => npcsUi.npcsFilterSortBy, set: (v) => { npcsUi.npcsFilterSortBy = v; } });
const sortDir = computed({ get: () => npcsUi.npcsFilterSortDir, set: (v) => { npcsUi.npcsFilterSortDir = v; } });

const partyOptions = computed(() => (party.value ?? []).map((m) => ({ id: m.id, name: m.name })));

const hasActiveFilters = computed(() => npcsUi.npcsHasActiveFilters);
function clearFilters() { npcsUi.resetNpcsFilters(); }

// ── Mobile filter chrome ────────────────────────────────────────────────────

const statusLabel = (v: string) => STATUS_OPTIONS.find((o) => o.value === v)?.label ?? v;
const relLabel = (v: string) => REL_OPTIONS.find((o) => o.value === v)?.label ?? v;
const locationLabel = (id: string) => locationOptions.value.find((l) => l.id === id)?.name ?? "Location";
const partyLabel = (id: string) => partyOptions.value.find((p) => p.id === id)?.name ?? "Connected";

// One chip per active filter; each removes only its own filter.
const activeChips = computed(() => {
  const chips: Array<{ key: string; label: string; clear: () => void }> = [];
  if (search.value) chips.push({ key: "search", label: `"${search.value}"`, clear: () => { search.value = ""; } });
  if (statusFilter.value !== "all") chips.push({ key: "status", label: statusLabel(statusFilter.value), clear: () => { statusFilter.value = "all"; } });
  if (relFilter.value !== "all") chips.push({ key: "rel", label: relLabel(relFilter.value), clear: () => { relFilter.value = "all"; } });
  if (locationFilter.value) chips.push({ key: "loc", label: locationLabel(locationFilter.value), clear: () => { locationFilter.value = ""; } });
  if (partyMemberFilter.value) chips.push({ key: "party", label: partyLabel(partyMemberFilter.value), clear: () => { partyMemberFilter.value = ""; } });
  if (sortBy.value !== "location" || sortDir.value !== "asc") {
    const option = SORT_OPTIONS.find((o) => o.value === sortBy.value) ?? SORT_OPTIONS[0];
    const direction = directionLabel(option, sortDir.value);
    chips.push({
      key: "sort",
      label: direction ? `${option.label}, ${direction}` : option.label,
      clear: () => { sortBy.value = "location"; sortDir.value = "asc"; },
    });
  }
  return chips;
});

// Badge count on the Filters button (search is shown as its own chip, so it
// is excluded here to keep the badge reflecting "filters" not "search").
const activeFilterCount = computed(() =>
  activeChips.value.filter((c) => c.key !== "search").length,
);

// Live "Show N" count for the filter sheet footer — mirrors NpcList filtering.
const matchCount = computed(() => {
  let list = npcs.value ?? [];
  if (search.value.trim()) {
    const q = search.value.trim().toLowerCase();
    list = list.filter(
      (n) =>
        n.name.toLowerCase().includes(q) ||
        n.disguise_name?.toLowerCase().includes(q) ||
        n.race?.toLowerCase().includes(q) ||
        n.occupation?.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }
  if (statusFilter.value !== "all") list = list.filter((n) => n.status === statusFilter.value);
  if (relFilter.value !== "all") list = list.filter((n) => n.relationship === relFilter.value);
  if (locationFilter.value) {
    const ids = getDescendantIds(locationFilter.value);
    list = list.filter((n) => n.location_id && ids.has(n.location_id));
  }
  return list.length;
});
</script>
