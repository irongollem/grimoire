<template>
  <div v-if="loading" role="status" class="flex flex-col gap-2">
    <span class="sr-only">Loading…</span>
    <div v-for="row in TREE_SKELETON" :key="row.id" class="flex items-center gap-2" :class="row.indent">
      <SkeletonBlock class="size-4 shrink-0 rounded" />
      <SkeletonBlock class="h-4" :class="row.width" />
    </div>
  </div>
  <p v-else-if="failed" role="alert" class="py-8 text-center text-body text-muted-foreground italic">
    Your places could not be read. Reload the Atlas.
  </p>
  <slot v-else-if="!totalCount" name="empty" />
  <template v-else>
    <slot name="pinned" />
    <AtlasPhoneList
      v-if="phone"
      :index="index"
      :selected-id="selectedId"
      :matches="matches"
      :text-only-ids="textOnlyIds"
      :is-filtered="isFiltered"
      :total-count="totalCount"
      :today-year="todayYear"
      :party-place-id="partyPlaceId"
      :new-ids="newIds"
      @select="$emit('select', $event)"
    />
    <AtlasRecentPlaces
      v-if="!isFiltered && recentIds.length"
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
      :is-filtered="isFiltered"
      :total-count="totalCount"
      :today-year="todayYear"
      :party-place-id="partyPlaceId"
      :new-ids="newIds"
      @select="$emit('select', $event)"
      @toggle="toggle"
      @collapse-all="locationsUi.collapseAllLocations()"
    />
  </template>
</template>

<script setup lang="ts">
/**
 * What the places card lists (#1460): the places opened lately, then the tree, or one level at a time on a phone.
 * The DM's card and the player's read it; which places those are is the caller's to say.
 */
import { computed } from "vue";
import { storeToRefs } from "pinia";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import AtlasPhoneList from "@/components/locations/atlas/AtlasPhoneList.vue";
import AtlasRecentPlaces from "@/components/locations/atlas/AtlasRecentPlaces.vue";
import AtlasTree from "@/components/locations/atlas/AtlasTree.vue";
import { loneBranchChain, type AtlasIndex } from "@/lib/locations/tree";
import { useCampaignStore } from "@/stores/campaign";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { LocationSummary } from "@/types/location.types";

const { index, totalCount } = defineProps<{
  index: AtlasIndex;
  matches: LocationSummary[];
  textOnlyIds: ReadonlySet<string>;
  isFiltered: boolean;
  totalCount: number;
  todayYear: number;
  partyPlaceId: string | null;
  /** Places revealed to this reader and not yet read. */
  newIds?: ReadonlySet<string>;
  phone: boolean;
  loading: boolean;
  failed: boolean;
}>();
defineEmits<{ select: [id: string] }>();

const RECENT_SHOWN = 3;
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

const locationsUi = useLocationsUiStore();
const { activeCampaignId } = storeToRefs(useCampaignStore());
const selectedId = computed(() => locationsUi.locationsSelectedId);

/** The places opened before this one, still there, newest first. */
const recentIds = computed(() => {
  const campaignId = activeCampaignId.value;
  if (!campaignId) return [];
  return (locationsUi.locationsRecent[campaignId]?.ids ?? [])
    .filter((id) => id !== selectedId.value && index.byId.has(id))
    .slice(0, RECENT_SHOWN);
});

/** Opening a branch opens the lone branches inside it; closing closes only itself. */
function toggle(id: string) {
  const opening = !locationsUi.locationsExpanded.has(id);
  locationsUi.toggleLocationExpanded(id);
  if (opening) locationsUi.revealLocationPath(loneBranchChain(index, id));
}
</script>
