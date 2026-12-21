<template>
  <AtlasDetailsSlip v-if="!open && location" :index="index" :location="location" @open="emit('open')" />

  <!-- The card (design 13, frames 03 and 04). The torn paper never scrolls or clips; the body inside it does. -->
  <section
    v-else-if="open"
    class="relative w-full lg:h-full lg:max-w-full"
    :class="(editing ? ui.atlasWritingWide : ui.atlasDetailsWide) ? 'lg:w-170' : 'lg:w-95'"
    aria-label="Details"
  >
    <div class="torn rounded-lg border border-border bg-card lg:h-full">
      <div class="@container mx-1.5 my-[0.4375rem] p-2.5 lg:h-[calc(100%-0.875rem)] lg:overflow-y-auto">
        <div v-if="loading" role="status" class="flex flex-col gap-4">
          <span class="sr-only">Loading…</span>
          <SkeletonBlock class="h-8 w-1/2" />
          <SkeletonBlock class="h-48 w-full" />
          <SkeletonBlock class="h-4 w-full" />
          <SkeletonBlock class="h-4 w-4/5" />
        </div>
        <EmptyState
          v-else-if="failed"
          title="Could not open this place"
          description="Reload the Atlas, or pick the place again."
        />
        <!-- Keyed by place: a draft must never follow the DM to another one. -->
        <LocationEditor v-else-if="location && editing" :key="location.id" :location="location" in-card />
        <div v-else-if="location" class="flex flex-col gap-3">
          <AtlasPlaceHead
            :key="location.id"
            :index="index"
            :location="location"
            :today-year="todayYear"
            @select="emit('select', $event)"
          />
          <AtlasPlaceTabs :location="location" @select="emit('select', $event)" />
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from "vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import AtlasDetailsSlip from "@/components/locations/atlas/AtlasDetailsSlip.vue";
import AtlasPlaceHead from "@/components/locations/atlas/AtlasPlaceHead.vue";
import AtlasPlaceTabs from "@/components/locations/atlas/AtlasPlaceTabs.vue";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { AtlasIndex } from "@/lib/locations/tree";
import type { Location } from "@/types/location.types";

// The writing card brings the rich text editor, which a DM who only reads never needs.
const LocationEditor = defineAsyncComponent(() => import("@/components/locations/place/LocationEditor.vue"));

const { inFlow = false } = defineProps<{
  location: Location | null;
  loading: boolean;
  failed: boolean;
  index: AtlasIndex;
  todayYear: number;
  editing: boolean;
  /** Below `lg` the card is part of the page and cannot be folded. */
  inFlow?: boolean;
}>();

const emit = defineEmits<{ select: [id: string]; open: [] }>();

const ui = useLocationsUiStore();
const open = computed(() => inFlow || ui.atlasDetailsOpen);
</script>
