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
        @click="add(section.id)"
      />
    </template>
  </p>
</template>

<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import type { PlaceSection, PlaceSectionId } from "@/composables/locations/usePlaceSections";
import { useLocationsUiStore, type PlaceTab } from "@/stores/ui/locations";

const { sections, tab, links = {}, actions = {} } = defineProps<{
  sections: readonly PlaceSection[];
  tab: PlaceTab;
  /** Sections whose adding happens on another page; the rest open their drawer. */
  links?: Partial<Record<PlaceSectionId, RouteLocationRaw>>;
  /** Sections whose adding is something the page does at once (the Atlas's new-place flow), neither a page nor a drawer. */
  actions?: Partial<Record<PlaceSectionId, () => void>>;
}>();

const ui = useLocationsUiStore();

function add(id: PlaceSectionId): void {
  const act = actions[id];
  if (act) act();
  else if (!links[id]) ui.placeDrawerOpen = { ...ui.placeDrawerOpen, [tab]: id };
}
</script>
