<template>
  <!-- The empty sections of a tab, folded into one line (design 13, frame 03). -->
  <p v-if="sections.length" class="flex flex-wrap items-baseline gap-x-1.5 px-0.5 py-2 text-caption text-muted-foreground">
    <span>Empty:</span>
    <template v-for="(section, i) in sections" :key="section.id">
      <span v-if="i" aria-hidden="true">·</span>
      <AppButton
        variant="link"
        size="inline"
        class="text-caption text-muted-foreground underline"
        :label="section.addLabel"
        :to="links[section.id]"
        @click="links[section.id] || open(section.id)"
      />
    </template>
  </p>
</template>

<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import type { PlaceSection, PlaceSectionId } from "@/composables/locations/usePlaceSections";
import { useLocationsUiStore, type PlaceTab } from "@/stores/ui/locations";

const { sections, tab, links = {} } = defineProps<{
  sections: readonly PlaceSection[];
  tab: PlaceTab;
  /** Sections whose adding happens on another page; the rest open their drawer. */
  links?: Partial<Record<PlaceSectionId, RouteLocationRaw>>;
}>();

const ui = useLocationsUiStore();

function open(id: PlaceSectionId): void {
  ui.placeDrawerOpen = { ...ui.placeDrawerOpen, [tab]: id };
}
</script>
