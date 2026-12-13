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

    <!-- ── Mobile list (<md): compact rows / grid ─────────────────────── -->
    <template v-else-if="isMobile">
      <MobileEntityMetaRow
        :shown="filtered.length"
        :total="npcs?.length ?? 0"
        plural="NPCs"
      />
      <!-- Windowed: only the rows near the viewport are mounted, so a long NPC
           list never holds every portrait decoded at once. -->
      <EntityMobileGrid :items="filtered" :item-key="npcKey" :layout="layout">
          <template #default="{ item: npc }">
        <BulkSelectableCard
          corner="bottom-right"
          :selected="bulk.isSelected(npc.id)"
          :selecting="bulk.selecting.value"
          @toggle="bulk.toggle(npc.id)"
        >
          <EntityMobileCard
            :layout="layout"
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
            :location="
              npc.location_id ? locationName(npc.location_id) : undefined
            "
            :shared="isShared(npc)"
            v-prefetch="`/npcs/${npc.id}`"
          />
        </BulkSelectableCard>
          </template>
      </EntityMobileGrid>
    </template>

    <!-- ── Desktop (≥md): grid of cards, or one row per NPC ──────────────── -->
    <EntityCollection
      v-else
      :items="filtered"
      :item-key="npcKey"
      :layout="layout"
      :ledger="NPC_LEDGER"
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
            :subtitle="npcSubtitle(npc)"
            :image-url="getNpcDisplayPortrait(npc)"
            :fallback-icon="IconNavNpcs"
            :tags="npcRowTags(npc)"
            :cells="npcLedgerCells(npc)"
            :status-class="npcStatusBg(npc.status)"
            :locked="lockedNpcIds.has(npc.id)"
            v-prefetch="`/npcs/${npc.id}`"
          />
        </BulkSelectableCard>
      </template>
    </EntityCollection>

    <p
      v-if="filtered.length && !isMobile"
      class="mt-4 text-caption text-muted-foreground italic text-right"
    >
      {{ filtered.length }} of {{ npcs?.length ?? 0 }} NPCs
    </p>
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
import { useListLayout } from "@/composables/useListLayout";
import EntityMobileGrid from "@/components/common/entity/EntityMobileGrid.vue";
import { IconNavNpcs } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { usePrefetchOnIntent } from "@/composables/usePrefetchOnIntent";
import { useCampaignLinkEnds } from "@/composables/connections/useConnections";
import { useAllLocations, useLocationTree } from "@/composables/locations/useLocations";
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

const { data: npcs, isLoading } = useNpcs();
// Resting on a card warms the detail route and its reads (id record, DM note,
// backlinks), so the open finds them in flight or done (#999).
const vPrefetch = usePrefetchOnIntent();
const isMobile = useIsMobile();
// The page header's toggle writes the same key.
const layout = useListLayout("npcs", "grid");
// The phone's grid is the two-column gallery skeleton.
// Low art swaps both for the text catalogue's (#1179): entries for a grid, the ledger for rows.
const { lowArt } = useLowArt();
const skeletonVariant = computed(() => {
  if (lowArt.value) return artFreeSkeleton(layout.value, isMobile.value);
  if (layout.value === "rows") return isMobile.value ? "rows" : "tiles";
  return isMobile.value ? "gallery" : "grid";
});

// An NPC is connected to a PC when a world link joins them, in either direction.
// Read only while the party-member filter has a value: the list itself needs no links.
const { data: campaignLinks } = useCampaignLinkEnds(() => props.partyMemberFilter !== "");
const connectedNpcIds = computed(() => {
  const pc = props.partyMemberFilter;
  const ids = new Set<string>();
  if (!pc) return ids;
  for (const l of campaignLinks.value ?? []) {
    if (l.from_kind === "npc" && l.to_kind === "party_member" && l.to_id === pc) ids.add(l.from_id);
    else if (l.to_kind === "npc" && l.from_kind === "party_member" && l.from_id === pc) ids.add(l.to_id);
  }
  return ids;
});
const { data: allLocations } = useAllLocations();
const { locationOptions, getDescendantIds } = useLocationTree();

const locationMap = computed(() => {
  const m = new Map<string, string>();
  for (const loc of allLocations.value ?? []) m.set(loc.id, loc.name);
  return m;
});

const locationOrder = computed(() => {
  const m = new Map<string, number>();
  locationOptions.value.forEach((loc, i) => m.set(loc.id, i));
  return m;
});

function locationName(id: string) {
  return locationMap.value.get(id) ?? "Unknown";
}

const filtered = computed(() => {
  let list = npcs.value ?? [];
  if (props.search.trim()) {
    const q = props.search.trim().toLowerCase();
    list = list.filter(
      (n) =>
        n.name.toLowerCase().includes(q) ||
        n.disguise_name?.toLowerCase().includes(q) ||
        n.race?.toLowerCase().includes(q) ||
        n.occupation?.toLowerCase().includes(q) ||
        (n.location_id
          ? locationMap.value.get(n.location_id)?.toLowerCase().includes(q)
          : false) ||
        n.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }
  if (props.statusFilter !== "all")
    list = list.filter((n) => n.status === props.statusFilter);
  if (props.relFilter !== "all")
    list = list.filter((n) => n.relationship === props.relFilter);
  if (props.locationFilter) {
    const locationIds = getDescendantIds(props.locationFilter);
    list = list.filter((n) => n.location_id && locationIds.has(n.location_id));
  }
  if (props.partyMemberFilter) {
    const ids = connectedNpcIds.value;
    list = list.filter((n) => ids.has(n.id));
  }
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

// Desktop row height before a row is measured (px); the phone layouts' live in
// EntityMobileGrid. NpcGridCard, derived in the default Vellum theme: 2 border +
// 144 artwork + 24 body padding (p-3) + 82 body (name 17, race/occupation 17,
// location 17, tag row 19 incl. pt-1, three gap-1 gaps) = 252.
const GRID_ROW_PX = 252;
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



// Low art's ledger (#1179, frame 03): what the grid card prints as occupation, place, relationship and tags.
const NPC_LEDGER: readonly LedgerColumn[] = [
  { label: "Occupation", track: "minmax(0,1fr)" },
  { label: "Place", track: "minmax(0,1fr)" },
  { label: "Standing", track: "6rem" },
  { label: "Tags", track: "minmax(0,1.2fr)" },
];

function npcLedgerCells(npc: NpcListRow): LedgerCell[] {
  return [
    npc.occupation,
    npc.location_id ? locationName(npc.location_id) : null,
    npc.relationship,
    npc.tags.length ? npc.tags.join(" · ") : null,
  ];
}

// Tags on the desktop row: the same facts the grid card carries as badges.
function npcRowTags(npc: NpcListRow): string[] {
  const tags: string[] = [npc.relationship, npc.status];
  if (npc.location_id) tags.push(locationName(npc.location_id));
  return tags;
}

// Mobile-card subtitle — mirrors the desktop "{race} - {occupation}" line,
// gracefully collapsing when one half is missing.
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
