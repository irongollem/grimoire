<template>
  <!-- "Here" (design 13, frames 03 and 24): what is in this place, one drawer each. -->
  <div :key="location.id" class="flex flex-col">
    <PlaceDrawer
      v-for="(section, i) in drawers"
      :id="section.id"
      :key="section.id"
      tab="here"
      :title="section.title"
      :count="section.count"
      :default-open="i === 0"
    >
      <PlaceCutList
        v-if="section.id === 'inside'"
        cut-key="inside"
        :items="inside"
        :match="matchName"
      >
        <template v-if="offPlan > 0" #tools>
          <AppButton variant="subtle" size="sm" class="shrink-0" :icon="IconLocation" :label="`${offPlan} not on the map`" data-testid="not-on-the-map" @click="ui.atlasStripFor = location.id" />
        </template>
        <template #default="{ shown }">
          <template v-for="group in groupByTier(shown)" :key="group.label">
            <h3 v-if="tiered" class="pt-1.5 text-label font-bold text-muted-foreground">{{ group.label }}</h3>
            <PlaceRow
              v-for="child in group.locations"
              :key="child.id"
              :name="child.name || 'Unnamed Location'"
              :dot="LOCATION_TYPE_COLORS[child.location_type]"
              :meta="LOCATION_TYPE_LABELS[child.location_type].toLowerCase()"
              :dim="isLocationOutOfEra(child, campaign.todayYear)"
              @click="emit('select', child.id)"
              @pointerenter="prefetch(child.id)"
              @focus="prefetch(child.id)"
            >
              <TagChip v-if="levelOf(child.id)" class="shrink-0">Level {{ levelOf(child.id) }}</TagChip>
              <span
                v-if="index.descendantCount.get(child.id)"
                class="shrink-0 text-caption-sm tabular-nums text-muted-foreground"
                :title="`${index.descendantCount.get(child.id)} places inside`"
                >{{ index.descendantCount.get(child.id) }}</span
              >
              <IconMap v-if="hasMapLayers(child)" class="h-3 w-3 shrink-0 text-muted-foreground" :aria-label="`${child.name} has a map`" />
            </PlaceRow>
          </template>
        </template>
      </PlaceCutList>

      <SiteRoomsPanel v-else-if="section.id === 'rooms'" :location-id="location.id" />
      <StoreInventory v-else-if="section.id === 'store'" :location-id="location.id" :owner-npc-name="ownerNpcName" />

      <PlaceCutList
        v-else-if="section.id === 'people'"
        v-slot="{ shown }"
        cut-key="people"
        :items="people ?? []"
        :match="matchPerson"
      >
        <PlaceRow
          v-for="npc in shown"
          :key="npc.id"
          :name="npc.name"
          :sub="[npc.race, npc.occupation].filter(Boolean).join(' · ')"
          :meta="npc.location_id && npc.location_id !== location.id ? index.byId.get(npc.location_id)?.name : undefined"
          :to="`/npcs/${npc.id}`"
        />
      </PlaceCutList>

      <div v-else-if="section.id === 'currentlyHere'" class="flex flex-col">
        <PlaceRow v-for="m in members" :key="m.id" :name="m.name" :meta="classLabels.labelOf(m.id)" :to="`/party/${m.id}`" />
      </div>

      <PlaceCutList
        v-else-if="section.id === 'encounters'"
        v-slot="{ shown }"
        cut-key="encounters"
        :items="encounters ?? []"
        :match="matchName"
      >
        <PlaceRow
          v-for="enc in shown"
          :key="enc.id"
          :name="enc.name"
          :meta="enc.is_finished ? 'Done' : undefined"
          :to="`/encounters/${enc.id}`"
        />
      </PlaceCutList>

      <LocationPlacements v-else-if="section.id === 'prepared'" :location-id="location.id" boards="without" />
      <LocationLootPanel
        v-else-if="section.id === 'loot' && location.campaign_id"
        bare
        :location-id="location.id"
        :campaign-id="location.campaign_id"
        :loot="loot ?? []"
      />
      <div v-else-if="section.id === 'noticeBoards'" class="flex flex-col items-start gap-2">
        <LocationPlacements class="self-stretch" :location-id="location.id" boards="only" />
        <AppButton
          variant="ghost"
          size="inline-xs"
          label="+ New notice board here"
          :to="`/notice-boards/new?at=${encodeURIComponent(location.id)}`"
        />
      </div>
      <LocationSortPanel v-else-if="section.id === 'sort'" :location-id="location.id" bare />
    </PlaceDrawer>

    <PlaceEmptyLine
      tab="here"
      :sections="emptyLine"
      :links="{ inside: `/locations/new?parent=${location.id}` }"
      :actions="noStore ? { store: addStore } : {}"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import TagChip from "@/components/common/TagChip.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import LocationSortPanel from "@/components/locations/atlas/LocationSortPanel.vue";
import LocationLootPanel from "@/components/locations/place/LocationLootPanel.vue";
import LocationPlacements from "@/components/locations/place/LocationPlacements.vue";
import PlaceDrawer from "@/components/locations/place/PlaceDrawer.vue";
import StoreInventory from "@/components/locations/place/StoreInventory.vue";
import PlaceCutList from "@/components/locations/place/tabs/PlaceCutList.vue";
import PlaceEmptyLine from "@/components/locations/place/tabs/PlaceEmptyLine.vue";
import PlaceRow from "@/components/locations/place/tabs/PlaceRow.vue";
import SiteRoomsPanel from "@/components/locations/site/SiteRoomsPanel.vue";
import { getPinnableDescendants, usePrefetchLocation } from "@/composables/locations/useLocations";
import { splitSections, usePlaceSections, type PlaceSection } from "@/composables/locations/usePlaceSections";
import { useNpc } from "@/composables/npcs/useNpcs";
import { useMemberClassLabels } from "@/composables/party/useMemberClassLabels";
import { IconLocation, IconMap } from "@/lib/icons";
import { isLocationOutOfEra } from "@/lib/locations/era";
import { levelOrdinal, levelsOf } from "@/lib/locations/levels";
import { hasMapLayers } from "@/lib/locations/resolveMap";
import { groupByTier, tierOf } from "@/lib/locations/tiers";
import { childrenOf } from "@/lib/locations/tree";
import { useCampaignStore } from "@/stores/campaign";
import { useLocationsUiStore } from "@/stores/ui/locations";
import { LOCATION_TYPE_COLORS, LOCATION_TYPE_LABELS, STORE_LOCATION_TYPES, type Location } from "@/types/location.types";

const { location } = defineProps<{ location: Location }>();
const emit = defineEmits<{ select: [id: string] }>();

const campaign = useCampaignStore();
const ui = useLocationsUiStore();
const prefetch = usePrefetchLocation();
const { index, inside, people, encounters, members, loot, isSite, hereSections } = usePlaceSections(() => location);

const split = computed(() => splitSections(hereSections.value, ui.placeDrawerOpen.here));
const drawers = computed(() => split.value.drawers);
/** "Empty: add a store" (frame 03): a settlement with no store anywhere in it offers one, through the new-place flow. */
const noStore = computed(() => {
  if (tierOf(location.location_type) !== "settlement" || !index.value.byId.has(location.id)) return false;
  const stack = [location.id];
  while (stack.length) {
    for (const child of childrenOf(index.value, stack.pop()!)) {
      if (child.location_type === "store") return false;
      stack.push(child.id);
    }
  }
  return true;
});
const emptyLine = computed<PlaceSection[]>(() => [
  ...split.value.emptyLine,
  ...(noStore.value ? [{ id: "store" as const, title: "Store", empty: true, addLabel: "add a store" }] : []),
]);
function addStore(): void {
  ui.atlasNewPlace = { parentId: location.id, type: "store" };
}

/**
 * "N not on the map" (frame 03): the places the tray would offer that have no pin yet on this place's own map. Shown
 * only where there is a map of its own to pin them on (a site's plan takes none), and it reveals the strip of them under the map bar.
 */
const offPlan = computed(() => {
  if (isSite.value || !hasMapLayers(location)) return 0;
  const pinned = new Set(location.map_pins.map((p) => p.child_location_id));
  return getPinnableDescendants(location.id, [...index.value.byId.values()]).filter((c) => !pinned.has(c.id)).length;
});

/** Subheads only where there is more than one scale of place to tell apart. */
const tiered = computed(() => groupByTier(inside.value).length > 1);

/** "Level N" for a child the DM made a floor of this site (#868, frame 02). */
function levelOf(childId: string): number | null {
  const self = index.value.byId.get(location.id);
  const info = isSite.value && self ? levelsOf(index.value, self) : null;
  return info ? levelOrdinal(info.levels, childId) : null;
}

const classLabels = useMemberClassLabels(() => members.value);

// Only a store shows its owner, so only that one person is read (#972).
const { data: ownerNpc } = useNpc(
  computed(() => (STORE_LOCATION_TYPES.has(location.location_type) && location.npc_owner_id ? location.npc_owner_id : "")),
);
const ownerNpcName = computed(() => ownerNpc.value?.name ?? null);

const matchName = (row: { name: string }, needle: string) => row.name.toLowerCase().includes(needle);
const matchPerson = (npc: { name: string; race: string | null; occupation: string | null }, needle: string) =>
  [npc.name, npc.race, npc.occupation].some((text) => text?.toLowerCase().includes(needle));
</script>
