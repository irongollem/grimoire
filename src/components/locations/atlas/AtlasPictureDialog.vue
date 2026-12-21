<template>
  <AppModal :open="open" size="md" @close="emit('close')">
    <ModalHeader :title="art.title.value" closeable @close="emit('close')" />
    <div
      ref="zone"
      class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
      @dragover.prevent
      @drop.prevent="art.drop($event.dataTransfer)"
    >
      <div v-if="art.nook.value" class="relative aspect-video overflow-hidden rounded-lg border border-border bg-muted">
        <BookNookPlayer :scene="art.nook.value.scene" :still="art.still.value" screen="wide" />
        <span class="absolute bottom-2 left-2 rounded bg-card/90 px-1.5 py-0.5 text-eyebrow font-semibold text-foreground" data-testid="nook-label">
          Book Nook
        </span>
      </div>
      <div v-else-if="art.still.value" class="relative overflow-hidden rounded-lg border border-border bg-muted">
        <img :src="art.still.value" :alt="art.name.value" class="max-h-[60dvh] w-full object-contain" />
        <AiImageBadge :src="art.still.value" />
      </div>
      <div v-else class="aspect-video rounded-lg border border-border bg-muted" data-testid="picture-empty" />

      <div class="flex flex-wrap gap-2">
        <AppButton
          v-if="art.nook.value"
          variant="outline"
          size="sm"
          :icon="IconEdit"
          label="Edit picture"
          :to="`/book-nook/${art.nook.value.id}`"
        />
        <AppButton
          v-else-if="art.illuminable.value"
          variant="outline"
          size="sm"
          :icon="IconEdit"
          label="Edit picture"
          @click="edit"
        />
        <AtlasPictureActions :art="art" />
        <AppButton
          v-if="art.canGenerate.value && art.imageUrl.value"
          variant="outline"
          size="sm"
          :icon="IconBrush"
          label="Refine"
          tooltip="Change one thing in this picture"
          @click="art.refineOpen.value = true"
        />
        <AppButton v-if="art.nook.value" variant="outline" size="sm" :icon="IconMonitor" label="Table screen" @click="openTableScreen" />
        <AppButton
          v-if="art.canStartNook.value && art.imageUrl.value"
          variant="outline"
          size="sm"
          :icon="IconNavBookNook"
          label="Bring it to life"
          :loading="art.starting.value"
          @click="art.bringToLife()"
        />
        <AppButton v-if="art.imageUrl.value" variant="destructive" size="sm" :icon="IconDelete" label="Remove" @click="art.replace(null)" />
      </div>
    </div>
  </AppModal>
</template>

<script setup lang="ts">
/**
 * The place's picture opened large (design 13, frame 12): a town's arms, a tavern's sign, a building's front door.
 * A Book Nook plays here. Drop or paste a file to replace it. "Edit picture" is the Book Nook studio for a nook and
 * the Illuminator for a still picture. The Table screen is offered for a nook only: without one it shows the map.
 */
import { useTemplateRef } from "vue";
import BookNookPlayer from "@/components/bookNook/BookNookPlayer.vue";
import AiImageBadge from "@/components/common/ai/AiImageBadge.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import AtlasPictureActions from "@/components/locations/atlas/AtlasPictureActions.vue";
import type { PlaceArt } from "@/composables/locations/usePlaceArt";
import { isImageFile, usePasteFiles } from "@/composables/usePasteFiles";
import { IconBrush, IconDelete, IconEdit, IconMonitor, IconNavBookNook } from "@/lib/icons";

const { art, open } = defineProps<{ art: PlaceArt; open: boolean }>();
const emit = defineEmits<{ close: [] }>();

usePasteFiles(useTemplateRef<HTMLElement>("zone"), ([file]) => void art.upload(file), { accept: isImageFile });

/** The Illuminator is a full screen of its own, so this dialog gets out of its way. */
function edit() {
  emit("close");
  art.illuminating.value = true;
}

function openTableScreen() {
  const place = art.location.value;
  if (place) window.open(`/locations/${place.id}/table`, "_blank", "noopener,noreferrer");
}
</script>
