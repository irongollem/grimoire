<template>
  <div class="pb-2">
    <VirtualGrid
      :items="items"
      :item-key="itemKey"
      :columns="layout === 'grid' ? 2 : 1"
      :estimate-row-height="estimate"
      :gap="layout === 'grid' ? 0.75 : 0.5"
    >
      <template #default="slotProps">
        <slot v-bind="slotProps" />
      </template>
    </VirtualGrid>
  </div>
</template>

<script setup lang="ts" generic="T">
/**
 * The phone layout of a catalogue of `EntityMobileCard`s (monsters, NPCs,
 * deities): the rows/grid preference, windowed so a long list never
 * holds every portrait decoded at once. One place for the card's measured row
 * heights, so a re-measure cannot leave the lists that share the card behind.
 */
import { computed } from "vue";
import VirtualGrid from "@/components/common/list/VirtualGrid.vue";
import { useLowArt } from "@/composables/useLowArt";
import type { ListLayout } from "@/composables/useListLayout";

const { items, itemKey, layout } = defineProps<{
  items: T[];
  itemKey: (item: T) => string | number;
  layout: ListLayout;
}>();

defineSlots<{
  default(props: { item: T; index: number }): unknown;
}>();

// EntityMobileCard's row heights (px), measured at a 390px phone on 8 Oct 2026.
// They decide where a restored scroll lands: coming back from a detail
// re-renders every unmeasured row above the viewport, and an estimate 2px off
// put the DM nine rows away in a 911-monster bestiary. The grid figure is that
// measurement (275) plus the name's second reserved line (20), added on
// 13 Dec 2026 and not yet re-measured.
const ROWS_ROW_PX = 78;
const GRID_ROW_PX = 295;
// Low art (#1179, frame 05) drops the thumbnail and the plate, so the rows are
// text only. Measured at a 390px phone on 13 Nov 2026: three lines and their
// padding come to 73 (the canvas guessed 62), the grid card is its fixed 88.
const LOW_ART_ROWS_ROW_PX = 73;
const LOW_ART_GRID_ROW_PX = 88;

const { lowArt } = useLowArt();
const estimate = computed(() => {
  if (layout === "grid") return lowArt.value ? LOW_ART_GRID_ROW_PX : GRID_ROW_PX;
  return lowArt.value ? LOW_ART_ROWS_ROW_PX : ROWS_ROW_PX;
});
</script>
