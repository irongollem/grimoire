<template>
  <!-- The DM's details card (design 13, frames 03, 04, 17 and 18). -->
  <AtlasDetailsPaper :in-sheet="inSheet" :wide="editing ? ui.atlasWritingWide : ui.atlasDetailsWide" :has-place="!!location">
    <template #slip>
      <AtlasDetailsSlip v-if="location" :index="index" :location="location" @open="emit('open')">
        <PresentControl kind="location" :id="location.id" size="sm" start-label="Present" />
      </AtlasDetailsSlip>
    </template>
    <AtlasDetailsBody :location="location" :loading="loading" :failed="failed" :index="index" :today-year="todayYear" :editing="editing" @select="emit('select', $event)" />
  </AtlasDetailsPaper>
</template>

<script setup lang="ts">
import AtlasDetailsBody from "@/components/locations/atlas/AtlasDetailsBody.vue";
import AtlasDetailsPaper from "@/components/locations/atlas/AtlasDetailsPaper.vue";
import AtlasDetailsSlip from "@/components/locations/atlas/AtlasDetailsSlip.vue";
import PresentControl from "@/components/moments/presented/PresentControl.vue";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { AtlasIndex } from "@/lib/locations/tree";
import type { Location } from "@/types/location.types";

const { inSheet = false } = defineProps<{
  location: Location | null;
  loading: boolean;
  failed: boolean;
  index: AtlasIndex;
  todayYear: number;
  editing: boolean;
  /** Below `lg` the card is the page of the bottom sheet: no paper of its own, and it cannot be folded. */
  inSheet?: boolean;
}>();

const emit = defineEmits<{ select: [id: string]; open: [] }>();

const ui = useLocationsUiStore();
</script>
