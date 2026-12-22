<template>
  <!-- Read, Here, Travel, Lore (design 13, frame 24). The tab is kept across places. -->
  <div class="flex flex-col gap-3">
    <TabBar
      :tabs="tabs"
      :model-value="ui.placeTab"
      :wrapper-class="compact ? '[&>button]:min-h-11 [&>button]:flex-1 [&>button]:justify-center [&>button]:px-1' : '[&>button]:flex-1 [&>button]:justify-center [&>button]:px-1'"
      @update:model-value="ui.placeTab = $event"
    />
    <template v-if="ui.placeTab === 'read'">
      <!-- The desk head carries these under the name; the phone's head has no room, so they open Read. -->
      <div v-if="compact" class="flex flex-wrap items-center gap-1.5 empty:hidden" data-testid="read-chips">
        <AtlasPlaceChips :location="location" :today-year="todayYear" :show-type="false" />
      </div>
      <PlaceReadTab :location="location" />
    </template>
    <PlaceHereTab v-else-if="ui.placeTab === 'here'" :location="location" @select="emit('select', $event)" />
    <PlaceTravelTab v-else-if="ui.placeTab === 'travel'" :location="location" />
    <PlaceLoreTab v-else :location="location" />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import TabBar, { type TabItem } from "@/components/common/controls/TabBar.vue";
import AtlasPlaceChips from "@/components/locations/atlas/AtlasPlaceChips.vue";
import PlaceHereTab from "@/components/locations/place/tabs/PlaceHereTab.vue";
import PlaceLoreTab from "@/components/locations/place/tabs/PlaceLoreTab.vue";
import PlaceReadTab from "@/components/locations/place/tabs/PlaceReadTab.vue";
import PlaceTravelTab from "@/components/locations/place/tabs/PlaceTravelTab.vue";
import { usePlaceSections } from "@/composables/locations/usePlaceSections";
import { useLocationsUiStore, type PlaceTab } from "@/stores/ui/locations";
import type { Location } from "@/types/location.types";

const { location, todayYear = 0, compact = false } = defineProps<{
  location: Location;
  todayYear?: number;
  /** The phone sheet: touch-sized tabs, and the chips the head has no room for open the Read tab. */
  compact?: boolean;
}>();
const emit = defineEmits<{ select: [id: string] }>();

const ui = useLocationsUiStore();
const { tabCounts } = usePlaceSections(() => location);

const tabs = computed<TabItem<PlaceTab>[]>(() => [
  { id: "read", label: "Read" },
  { id: "here", label: "Here", count: tabCounts.value.here },
  { id: "travel", label: "Travel", count: tabCounts.value.travel },
  { id: "lore", label: "Lore", count: tabCounts.value.lore },
]);
</script>
