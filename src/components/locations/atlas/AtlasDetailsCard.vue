<template>
  <!-- On a phone the card is the bottom sheet's page (frames 17 and 18): the sheet is the paper and does the scrolling. -->
  <div v-if="inSheet" class="@container">
    <AtlasDetailsBody :location="location" :loading="loading" :failed="failed" :index="index" :today-year="todayYear" :editing="editing" @select="emit('select', $event)" />
  </div>

  <AtlasDetailsSlip v-else-if="!ui.atlasDetailsOpen && location" :index="index" :location="location" @open="emit('open')" />

  <!-- The card (design 13, frames 03 and 04). The torn paper never scrolls or clips; the body inside it does. -->
  <section
    v-else-if="ui.atlasDetailsOpen"
    class="relative h-full max-w-full"
    :class="(editing ? ui.atlasWritingWide : ui.atlasDetailsWide) ? 'w-170' : 'w-95'"
    aria-label="Details"
  >
    <div class="torn h-full rounded-lg border border-border bg-card">
      <div class="@container mx-1.5 my-[0.4375rem] h-[calc(100%-0.875rem)] overflow-y-auto p-2.5">
        <AtlasDetailsBody :location="location" :loading="loading" :failed="failed" :index="index" :today-year="todayYear" :editing="editing" @select="emit('select', $event)" />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import AtlasDetailsBody from "@/components/locations/atlas/AtlasDetailsBody.vue";
import AtlasDetailsSlip from "@/components/locations/atlas/AtlasDetailsSlip.vue";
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
