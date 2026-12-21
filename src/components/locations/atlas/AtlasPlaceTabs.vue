<template>
  <!-- Read, Here, Travel, Lore (design 13, frame 24). The tab is kept across places. -->
  <div class="flex flex-col gap-3">
    <TabBar
      :tabs="tabs"
      :model-value="ui.placeTab"
      wrapper-class="[&>button]:flex-1 [&>button]:justify-center [&>button]:px-1"
      @update:model-value="ui.placeTab = $event"
    />
    <PlaceReadTab v-if="ui.placeTab === 'read'" :location="location" />
    <PlaceHereTab v-else-if="ui.placeTab === 'here'" :location="location" @select="emit('select', $event)" />
    <PlaceTravelTab v-else-if="ui.placeTab === 'travel'" :location="location" />
    <PlaceLoreTab v-else :location="location" />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import TabBar, { type TabItem } from "@/components/common/controls/TabBar.vue";
import PlaceHereTab from "@/components/locations/place/tabs/PlaceHereTab.vue";
import PlaceLoreTab from "@/components/locations/place/tabs/PlaceLoreTab.vue";
import PlaceReadTab from "@/components/locations/place/tabs/PlaceReadTab.vue";
import PlaceTravelTab from "@/components/locations/place/tabs/PlaceTravelTab.vue";
import { usePlaceSections } from "@/composables/locations/usePlaceSections";
import { useLocationsUiStore, type PlaceTab } from "@/stores/ui/locations";
import type { Location } from "@/types/location.types";

const { location } = defineProps<{ location: Location }>();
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
