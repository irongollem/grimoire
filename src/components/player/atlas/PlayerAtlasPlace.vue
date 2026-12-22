<template>
  <!-- One place in the player's details card: the head, then the tabs that have something in them. -->
  <div class="flex flex-col gap-3">
    <PlayerAtlasHead
      :index="index"
      :location="location"
      :compact="compact"
      @select="emit('select', $event)"
      @note="openNote"
      @lightbox="lightboxSrc = $event"
    />
    <template v-if="tab">
      <AtlasTabStrip :tabs="sections.tabs.value" :model-value="tab" :compact="compact" @update:model-value="ui.placeTab = $event" />
      <PlayerPlaceReadTab
        v-if="tab === 'read'"
        ref="read"
        :location="location"
        :has-picture="sections.hasPicture.value"
        :has-description="sections.hasDescription.value"
        :has-notes="sections.hasNotes.value"
        @lightbox="lightboxSrc = $event"
      />
      <PlayerPlaceHereTab
        v-else-if="tab === 'here'"
        :location="location"
        :places="sections.places.value"
        :rooms="sections.site.rooms.value"
        :rooms-label="sections.site.roomsLabel.value"
        :ways-label="sections.site.waysLabel.value"
        :has-wares="sections.hasWares.value"
        :npcs="sections.npcs.value"
        :boards="sections.boards.value"
        @select="emit('select', $event)"
      />
      <PlayerPlaceTravelTab v-else :place-id="location.id" :roads="sections.roads.value" />
    </template>
    <ImageLightbox :src="lightboxSrc" :alt="location.name" @close="lightboxSrc = null" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from "vue";
import ImageLightbox from "@/components/common/overlays/ImageLightbox.vue";
import AtlasTabStrip from "@/components/locations/atlas/AtlasTabStrip.vue";
import PlayerAtlasHead from "@/components/player/atlas/PlayerAtlasHead.vue";
import PlayerPlaceHereTab from "@/components/player/atlas/PlayerPlaceHereTab.vue";
import PlayerPlaceReadTab from "@/components/player/atlas/PlayerPlaceReadTab.vue";
import PlayerPlaceTravelTab from "@/components/player/atlas/PlayerPlaceTravelTab.vue";
import { usePlayerPlaceSections } from "@/composables/locations/usePlayerPlaceSections";
import type { AtlasIndex } from "@/lib/locations/tree";
import { useLocationsUiStore, type PlaceTab } from "@/stores/ui/locations";
import type { Location } from "@/types/location.types";

/** Mounted per place (keyed by the card), so an opened note or picture never follows the player to another one. */
const { index, location, compact = false } = defineProps<{ index: AtlasIndex; location: Location; compact?: boolean }>();
const emit = defineEmits<{ select: [id: string] }>();

const ui = useLocationsUiStore();
const noteOpen = ref(false);
const lightboxSrc = ref<string | null>(null);
const sections = usePlayerPlaceSections(
  () => location,
  () => index,
  () => noteOpen.value,
);

/** The tab kept across places, or the first this place has; none when it has nothing. */
const tab = computed<PlaceTab | null>(() => {
  const ids = sections.tabs.value.map((t) => t.id);
  return ids.includes(ui.placeTab) ? ui.placeTab : (ids[0] ?? null);
});

const read = useTemplateRef<InstanceType<typeof PlayerPlaceReadTab>>("read");
async function openNote(): Promise<void> {
  noteOpen.value = true;
  ui.placeTab = "read";
  await nextTick();
  read.value?.showNotes();
}
</script>
