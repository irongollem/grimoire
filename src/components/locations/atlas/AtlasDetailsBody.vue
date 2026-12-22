<template>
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
  <!-- A phone writes on a screen of its own (README: "writing is a full screen editor"), over the map and the sheet. -->
  <Teleport v-else-if="location && editing && phone" to="body">
    <div class="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-background pt-[env(safe-area-inset-top)]" data-testid="writing-screen">
      <LocationEditor :key="location.id" :location="location" in-card full-screen />
    </div>
  </Teleport>
  <LocationEditor v-else-if="location && editing" :key="location.id" :location="location" in-card />
  <div v-else-if="location" class="flex flex-col gap-3">
    <AtlasPlaceHead
      :key="location.id"
      :index="index"
      :location="location"
      :today-year="todayYear"
      :compact="phone"
      @select="emit('select', $event)"
    />
    <AtlasPlaceTabs :location="location" :today-year="todayYear" :compact="phone" @select="emit('select', $event)" />
  </div>
</template>

<script setup lang="ts">
import { defineAsyncComponent } from "vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import AtlasPlaceHead from "@/components/locations/atlas/AtlasPlaceHead.vue";
import AtlasPlaceTabs from "@/components/locations/atlas/AtlasPlaceTabs.vue";
import { useBelow } from "@/composables/useBreakpoint";
import type { AtlasIndex } from "@/lib/locations/tree";
import type { Location } from "@/types/location.types";

// The writing card brings the rich text editor, which a DM who only reads never needs.
const LocationEditor = defineAsyncComponent(() => import("@/components/locations/place/LocationEditor.vue"));

defineProps<{
  location: Location | null;
  loading: boolean;
  failed: boolean;
  index: AtlasIndex;
  todayYear: number;
  editing: boolean;
}>();

const emit = defineEmits<{ select: [id: string] }>();

/** Below lg the card is the phone sheet: a compact head, and writing on a screen of its own. */
const phone = useBelow("lg");
</script>
