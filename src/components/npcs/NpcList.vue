<template>
  <div>
    <BulkScopeBar
      v-if="bulk.selecting.value"
      :count="bulk.count.value"
      :selectable-count="selectableIds.length"
      :busy="bulkMoving"
      :campaign-name="activeCampaign?.name ?? null"
      :allow-general-scope="allowGeneralScope"
      class="mb-3"
      @select-all="selectAllShown"
      @clear="bulk.clear"
      @stop="bulk.stop"
      @move="moveSelection"
      @copy="openCopyDialog"
    >
      <BulkOpenBookActions
        entity-type="npc"
        noun="NPC"
        :selected-ids="[...bulk.selectedIds.value]"
        :is-eligible="npcBookEligible"
        :busy="bulkMoving"
      />
    </BulkScopeBar>

    <MobileEntityMetaRow
      v-if="!isLoading && npcs?.length"
      :shown="filtered.length"
      :total="npcs.length"
      plural="NPCs"
    />

    <ListSkeleton
      v-if="isLoading"
      :variant="skeletonVariant"
      :columns="layout === 'rows' ? 1 : 4"
      :count="isMobile ? 7 : 12"
    />

    <EmptyState
      v-else-if="
        !filtered.length &&
        !props.search &&
        props.statusFilter === 'all' &&
        props.relFilter === 'all' &&
        !props.locationFilter &&
        !props.partyMemberFilter
      "
      title="No NPCs yet"
      description="Populate your realm with merchants, villains, sages, and more."
    >
      <template #icon><IconNavNpcs class="h-16 w-16" /></template>
      <template #action>
        <AppButton variant="primary" size="lg" label="Add your first NPC" @click="handleNew" />
      </template>
    </EmptyState>

    <p
      v-else-if="!filtered.length"
      class="text-center text-body text-muted-foreground italic py-12"
    >
      No NPCs match your filters.
    </p>

    <!-- ── Phone gallery (<md) ───────────────────────────────────────────
         Windowed: only the rows near the viewport are mounted, so a long NPC
         list never holds every portrait decoded at once. -->
    <EntityMobileGrid
      v-else-if="isMobile && layout === 'grid'"
      :items="filtered"
      :item-key="npcKey"
      layout="grid"
    >
      <template #default="{ item: npc }">
        <BulkSelectableCard
          corner="bottom-right"
          :selected="bulk.isSelected(npc.id)"
          :selecting="bulk.selecting.value"
          @toggle="bulk.toggle(npc.id)"
        >
          <EntityMobileCard
            layout="grid"
            :to="`/npcs/${npc.id}`"
            :title="getNpcDisplayName(npc) ?? '???'"
            :subtitle="npcSubtitle(npc)"
            :eyebrow="npc.race"
            :stat="npc.occupation"
            :image-url="getNpcDisplayPortrait(npc)"
            :focal-point="getNpcDisplayFocalPoint(npc)"
            :placeholder="placeholderUrl('npc')"
            :badge-text="npc.relationship"
            :badge-class="npcRelationshipBg(npc.relationship)"
            :status-class="npcStatusBg(npc.status)"
            :status-label="npcStatusLabel(npc.status)"
            :location="
              npc.location_id ? locationName(npc.location_id) : undefined
            "
            :shared="isShared(npc)"
            :locked="lockedNpcIds.has(npc.id)"
            v-prefetch="`/npcs/${npc.id}`"
          />
        </BulkSelectableCard>
      </template>
    </EntityMobileGrid>

    <!-- ── Rows at every width (one ledger line per NPC), or the desktop grid ── -->
    <EntityCollection
      v-else
      :items="filtered"
      :item-key="npcKey"
      :layout="layout"
      :ledger="NPC_LEDGER"
      ledger-always
      :grid-columns="desktopColumns"
      :grid-row-estimate="GRID_ROW_PX"
      :art-free-row-estimate="ART_FREE_ROW_PX"
    >
      <template #card="{ item: npc }">
        <BulkSelectableCard
          corner="bottom-right"
          :selected="bulk.isSelected(npc.id)"
          :selecting="bulk.selecting.value"
          @toggle="bulk.toggle(npc.id)"
        >
          <NpcGridCard
            :npc="npc"
            :location-name="
              npc.location_id ? locationName(npc.location_id) : undefined
            "
            :locked="lockedNpcIds.has(npc.id)"
            v-prefetch="`/npcs/${npc.id}`"
          />
        </BulkSelectableCard>
      </template>
      <template #row="{ item: npc }">
        <BulkSelectableCard
          corner="top-right"
          :selected="bulk.isSelected(npc.id)"
          :selecting="bulk.selecting.value"
          @toggle="bulk.toggle(npc.id)"
        >
          <EntityListRow
            :to="`/npcs/${npc.id}`"
            :title="getNpcDisplayName(npc) ?? '???'"
            :fallback-icon="IconNavNpcs"
            :cells="npcLedgerCells(npc)"
            :status-class="npcStatusBg(npc.status)"
            :status-label="npcStatusLabel(npc.status)"
            :locked="lockedNpcIds.has(npc.id)"
            v-prefetch="`/npcs/${npc.id}`"
          />
        </BulkSelectableCard>
      </template>
    </EntityCollection>
  </div>

  <PaywallModal v-model="showPaywall" resource="npcs" />

  <CopyToCampaignDialog
    v-if="copyWanted"
    :open="copyOpen"
    table="npcs"
    :ids="copyIds"
    label="NPC"
    @close="copyOpen = false"
    @copied="onCopied"
    @quota-exceeded="onQuotaExceeded"
  />
</template>

<script setup lang="ts">
import type { SortDir } from "@/lib/noteSort";
import { ref, computed, watch, defineAsyncComponent } from "vue";
import { useRouter } from "vue-router";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useScrollRestore } from "@/composables/useScrollRestore";
import { useBreakpointColumns } from "@/composables/useGridColumns";
import EntityCollection from "@/components/common/list/EntityCollection.vue";
import EntityListRow from "@/components/common/entity/EntityListRow.vue";
import { useLowArt } from "@/composables/useLowArt";
import { artFreeSkeleton, type LedgerCell, type LedgerColumn } from "@/components/common/list/ledger";
import { useNpcListLayout } from "@/composables/npcs/useNpcListLayout";
import EntityMobileGrid from "@/components/common/entity/EntityMobileGrid.vue";
import { IconNavNpcs } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useFilteredNpcs } from "@/composables/npcs/useFilteredNpcs";
import { usePrefetchOnIntent } from "@/composables/usePrefetchOnIntent";
import { useLocationTree } from "@/composables/locations/useLocations";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import EntityMobileCard from "@/components/common/entity/EntityMobileCard.vue";
import MobileEntityMetaRow from "@/components/common/entity/MobileEntityMetaRow.vue";
import NpcGridCard from "@/components/npcs/NpcGridCard.vue";
import {
  getNpcDisplayName,
  getNpcDisplayPortrait,
  getNpcDisplayFocalPoint,
  npcRelationshipBg,
  npcStatusBg,
  npcStatusLabel,
} from "@/lib/npcDisplay";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";
import type { NpcListRow } from "@/types/npc.types";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import { useQuota } from "@/composables/billing/useQuota";
import { storeToRefs } from "pinia";
import BulkOpenBookActions from "@/components/common/list/BulkOpenBookActions.vue";
import BulkScopeBar from "@/components/common/list/BulkScopeBar.vue";
import BulkSelectableCard from "@/components/common/list/BulkSelectableCard.vue";
import { useNpcBookRule } from "@/composables/openBook/useNpcBookRule";
import { useBulkSelection } from "@/composables/useBulkSelection";
import { useCopyToCampaignFlow } from "@/composables/campaign/useCopyToCampaignFlow";
import { useMoveToCampaignFlow } from "@/composables/campaign/useMoveToCampaignFlow";
import { bulkScopeAllowsGeneral } from "@/composables/campaign/useBulkCampaignScope";
import { useCampaignStore } from "@/stores/campaign";

// The copy dialog brings the whole copy engine, so it loads when a copy is first asked for.
const CopyToCampaignDialog = defineAsyncComponent(() => import("@/components/common/overlays/CopyToCampaignDialog.vue"));

const router = useRouter();
const { canCreate, quota: npcQuota } = useQuota("npcs");
const showPaywall = ref(false);

function handleNew() {
  if (!canCreate.value) {
    showPaywall.value = true;
    return;
  }
  router.push("/npcs/new");
}

const props = defineProps<{
  search: string;
  statusFilter: string;
  relFilter: string;
  locationFilter: string;
  partyMemberFilter: string;
  sortBy: "name" | "location";
  /** A name sort's direction; the location sort follows the Atlas and ignores it. */
  sortDir: SortDir;
}>();

const { npcs, isLoading, locationNames, filtered: matches } = useFilteredNpcs(() => props);
// Resting on a card warms the detail route and its reads (id record, DM note,
// backlinks), so the open finds them in flight or done (#999).
const vPrefetch = usePrefetchOnIntent();
const isMobile = useIsMobile();
// The page header's toggle reads and writes the same choice.
const layout = useNpcListLayout();
// Rows are the ledger at every width. The phone's grid is the two-column gallery
// skeleton; low art swaps the grid's for the text catalogue's (#1179).
const { lowArt } = useLowArt();
const skeletonVariant = computed(() => {
  if (layout.value === "rows") return "ledger";
  if (lowArt.value) return artFreeSkeleton("grid", isMobile.value);
  return isMobile.value ? "gallery" : "grid";
});

const { locationOptions } = useLocationTree();

const locationOrder = computed(() => {
  const m = new Map<string, number>();
  locationOptions.value.forEach((loc, i) => m.set(loc.id, i));
  return m;
});

function locationName(id: string) {
  return locationNames.value.get(id) ?? "Unknown";
}

const filtered = computed(() => {
  let list = matches.value;
  if (props.sortBy === "location") {
    const order = locationOrder.value;
    list = [...list].sort((a, b) => {
      const ai = a.location_id
        ? (order.get(a.location_id) ?? Infinity)
        : Infinity;
      const bi = b.location_id
        ? (order.get(b.location_id) ?? Infinity)
        : Infinity;
      if (ai !== bi) return ai - bi;
      return a.name.localeCompare(b.name);
    });
  } else {
    const mult = props.sortDir === "desc" ? -1 : 1;
    list = [...list].sort((a, b) => a.name.localeCompare(b.name) * mult);
  }
  return list;
});

// The whole filtered list is in hand, so only the scroll position needs
// restoring; VirtualGrid windows what is mounted.
useScrollRestore("npcs");

// Desktop grid row height before a row is measured (px), measured at 1440 px in the
// Vellum theme on 13 Dec 2026; the phone gallery's lives in EntityMobileGrid.
const GRID_ROW_PX = 299;
// The art-free card (#1179) carries the place and a tag line besides the usual
// eyebrow, name and foot: 147 px with one tag line, 167 when the tags wrap,
// measured at 1440 px on 13 Nov 2026.
const ART_FREE_ROW_PX = 150;

// Mirrors the grid classes this list used to carry:
// `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4`.
const desktopColumns = useBreakpointColumns({ base: 1, sm: 2, lg: 3, xl: 4 });
const npcKey = (npc: NpcListRow) => npc.id;

const lockedNpcIds = computed((): Set<string> => {
  const q = npcQuota.value;
  if (!q || q.unlimited || q.current <= q.limit) return new Set();
  const overCount = q.current - q.limit;
  const sorted = [...(npcs.value ?? [])].sort(
    (a, b) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );
  return new Set(sorted.slice(-overCount).map((n) => n.id));
});



// One line per NPC (#1179 frame 03, #1437). The short facts come first: below lg the cells are one truncated
// line, and a long occupation in front would push the standing and the place off it.
const NPC_LEDGER: readonly LedgerColumn[] = [
  { label: "Standing", track: "6rem" },
  { label: "Place", track: "minmax(0,1fr)" },
  { label: "Occupation", track: "minmax(0,1fr)" },
  { label: "Tags", track: "minmax(0,1.2fr)" },
];

function npcLedgerCells(npc: NpcListRow): LedgerCell[] {
  return [
    npc.relationship.charAt(0).toUpperCase() + npc.relationship.slice(1),
    npc.location_id ? locationName(npc.location_id) : null,
    npc.occupation,
    npc.tags.length ? npc.tags.join(" · ") : null,
  ];
}

// Mobile-card subtitle: "{race} - {occupation}", collapsing when one half is missing.
function npcSubtitle(npc: NpcListRow): string | undefined {
  const parts = [npc.race, npc.occupation].filter(Boolean) as string[];
  return parts.length ? parts.join(" - ") : undefined;
}

// ── Sharing ───────────────────────────────────────────────────────────────────
//
// The mobile card still wants to know whether an NPC is shared, to draw its
// badge. Everything else — the audience, the field list, the default fields on
// first reveal, the play-mode narration — is `NpcRevealControl`'s, which is why
// ~90 lines of popover left this file.

function isShared(npc: NpcListRow): boolean {
  return npc.audience !== "nobody";
}

// ── Bulk selection (#885) ───────────────────────────────────────────────────
//
// Owned here, not in a domain UI store: transient per-visit selection, not a list
// filter — mirrors MonsterList.vue. Unlike monsters, no NPC row is shared/
// library content, so every filtered row is selectable.
const bulk = useBulkSelection();
const { activeCampaign } = storeToRefs(useCampaignStore());

// npc_inventory has a NOT NULL campaign_id (#885) — a general move can never
// carry an NPC's inventory, so the bar never offers it here. See
// bulkScopeAllowsGeneral's docstring and BulkScopeBar's allowGeneralScope.
const allowGeneralScope = bulkScopeAllowsGeneral("npcs");

// Every row a bulk move/copy may legally touch: passes the current filters.
// Reused by "select all" and by the prune below, so both always agree on
// what's selectable.
const selectableIds = computed(() => filtered.value.map((n) => n.id));

// The filters can change (or the underlying list refetch) while rows are
// selected; prune whenever the selectable set changes so a stale id from a
// now-hidden row never lingers in the selection or reaches the mutation
// (#875).
watch(selectableIds, (ids) => bulk.pruneTo(ids));

function selectAllShown() {
  // "Shown" means every row passing the current filters, not just the
  // mounted/painted subset — taken from `filtered`.
  bulk.selectAll(selectableIds.value);
}

const { moving: bulkMoving, move: moveSelection } = useMoveToCampaignFlow({
  table: "npcs",
  noun: "NPC",
  selectableIds: () => selectableIds.value,
  pruneTo: bulk.pruneTo,
  stop: bulk.stop,
  campaignName: () => activeCampaign.value?.name ?? null,
});

// The book's NPC rule (shared name, and the party directly or through a sharing place), not just the audience.
const { blockFor } = useNpcBookRule();
function npcBookEligible(id: string): boolean {
  const npc = npcs.value?.find((n) => n.id === id);
  return npc !== undefined && blockFor(npc) === null;
}

function toggleSelectMode() {
  if (bulk.selecting.value) bulk.stop();
  else bulk.selecting.value = true;
}

// ── Copy to campaign (#885) ─────────────────────────────────────────────────
//
// Same pruning discipline as moveSelection — `useCopyToCampaignFlow` owns
// that. npcs carries the enforce_quota trigger — the dialog surfaces a
// rejected insert as a `quota-exceeded` event rather than owning a paywall
// itself; this reuses the same PaywallModal this file already mounts for its
// own create flow via the flow's callback.
const {
  copyOpen,
  copyIds,
  openCopy: openCopyDialog,
  onCopied,
  onQuotaExceeded,
} = useCopyToCampaignFlow({
  noun: "NPC",
  selectableIds: () => selectableIds.value,
  pruneTo: bulk.pruneTo,
  stop: bulk.stop,
  onQuotaExceeded: () => { showPaywall.value = true; },
});
// Kept once asked for, so the dialog can animate shut.
const copyWanted = ref(false);
watch(copyOpen, (open) => {
  if (open) copyWanted.value = true;
});

defineExpose({ selecting: bulk.selecting, toggleSelectMode });
</script>
