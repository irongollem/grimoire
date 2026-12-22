<template>
  <!-- "Lore" (design 13, frame 24): clues, habitat, connections and mentions. DM only. -->
  <div :key="location.id" class="flex flex-col">
    <PlaceDrawer
      v-for="(section, i) in drawers"
      :id="section.id"
      :key="section.id"
      tab="lore"
      :title="section.title"
      :count="section.count"
      :default-open="i === 0"
    >
      <CanonHere v-if="section.id === 'clues'" kind="location" :id="location.id" flush />
      <PlaceHabitat v-else-if="section.id === 'habitat'" :place-id="location.id" />
      <ConnectionsSection
        v-else-if="section.id === 'connections'"
        :subject="{ kind: 'location', id: location.id }"
        :subject-name="location.name"
        bare
      />
      <EntityBacklinks v-else-if="section.id === 'mentioned'" :entity-id="location.id" bare />
    </PlaceDrawer>
    <PlaceEmptyLine tab="lore" :sections="emptyLine" />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import CanonHere from "@/components/canon/CanonHere.vue";
import PlaceHabitat from "@/components/canon/ecology/PlaceHabitat.vue";
import EntityBacklinks from "@/components/common/entity/EntityBacklinks.vue";
import ConnectionsSection from "@/components/connections/ConnectionsSection.vue";
import PlaceDrawer from "@/components/locations/place/PlaceDrawer.vue";
import PlaceEmptyLine from "@/components/locations/place/tabs/PlaceEmptyLine.vue";
import { splitSections, usePlaceSections } from "@/composables/locations/usePlaceSections";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { Location } from "@/types/location.types";

const { location } = defineProps<{ location: Location }>();
const ui = useLocationsUiStore();
const { loreSections } = usePlaceSections(() => location);

const split = computed(() => splitSections(loreSections.value, ui.placeDrawerOpen.lore));
const drawers = computed(() => split.value.drawers);
const emptyLine = computed(() => split.value.emptyLine);
</script>
