<template>
  <!-- The player's head of the details card (frames 15, 20, 21 and 22): nothing here edits the place. -->
  <AtlasPlaceHeadLayout :index="index" :place-id="location.id" :name="location.name" :compact="compact" @select="emit('select', $event)">
    <template v-if="hasPicture" #picture>
      <AtlasPictureFrame
        :still="still"
        :nook="!!nook"
        :low-art="lowArt"
        :name="location.name"
        has-picture
        :compact="compact"
        @open="openPicture"
      />
    </template>
    <template #subtitle>
      <AtlasPlaceSubtitleLine :index="index" :location="location" @select="emit('select', $event)" />
    </template>
    <template #meta>
      <div class="mt-1 flex flex-wrap items-center gap-1.5">
        <AtlasTypeChip :type="location.location_type" :class="outOfEra && 'opacity-50'" data-testid="type-chip" />
      </div>
    </template>
    <template #actions>
      <AppButton
        variant="outline"
        :size="compact ? 'md' : 'sm'"
        :icon="IconStar"
        label="Favourite"
        :active="isFavourite"
        :aria-pressed="isFavourite"
        @click="toggleFavourite(location.id)"
      />
      <AppButton variant="outline" :size="compact ? 'md' : 'sm'" :icon="IconEdit" label="My note" @click="emit('note')" />
    </template>
  </AtlasPlaceHeadLayout>
  <BookNookFullscreen v-if="nook" ref="fullscreen" :scene="nook.scene" :still="nook.still_url ?? location.image_url" />
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from "vue";
import { storeToRefs } from "pinia";
import BookNookFullscreen from "@/components/bookNook/BookNookFullscreen.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AtlasPictureFrame from "@/components/locations/atlas/AtlasPictureFrame.vue";
import AtlasPlaceHeadLayout from "@/components/locations/atlas/AtlasPlaceHeadLayout.vue";
import AtlasPlaceSubtitleLine from "@/components/locations/atlas/AtlasPlaceSubtitleLine.vue";
import AtlasTypeChip from "@/components/locations/atlas/AtlasTypeChip.vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { usePlaceNook } from "@/composables/bookNook/usePlaceNook";
import { usePlayerFavourites } from "@/composables/player/usePlayerFavourites";
import { useLowArt } from "@/composables/useLowArt";
import { IconEdit, IconStar } from "@/lib/icons";
import { isLocationOutOfEra } from "@/lib/locations/era";
import type { AtlasIndex } from "@/lib/locations/tree";
import { useCampaignStore } from "@/stores/campaign";
import type { Location } from "@/types/location.types";

const { index, location, compact = false } = defineProps<{ index: AtlasIndex; location: Location; compact?: boolean }>();
const emit = defineEmits<{ select: [id: string]; note: []; lightbox: [src: string] }>();

const { todayYear } = storeToRefs(useCampaignStore());
const outOfEra = computed(() => isLocationOutOfEra(location, todayYear.value));

const { favouriteIds, toggleFavourite } = usePlayerFavourites("location");
const isFavourite = computed(() => favouriteIds.value.has(location.id));

const { lowArt } = useLowArt();
const { shownArt } = useHideAiArt();
const { nook } = usePlaceNook(computed(() => location));
const still = computed(() => (lowArt.value ? null : shownArt(nook.value?.still_url ?? location.image_url)));
// Low art draws a "Picture" button in place of the art, so a picture is there whether or not it is drawn.
const hasPicture = computed(() => !!nook.value || !!shownArt(location.image_url));

const fullscreen = useTemplateRef<InstanceType<typeof BookNookFullscreen>>("fullscreen");
/** Nothing awaited first: opening a nook is the tap an iPhone needs before it grants the motion prompt. */
function openPicture(event: MouseEvent) {
  if (nook.value) fullscreen.value?.open((event.currentTarget as HTMLElement).getBoundingClientRect());
  else if (location.image_url) emit("lightbox", location.image_url);
}
</script>
