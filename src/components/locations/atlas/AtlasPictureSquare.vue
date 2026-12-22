<template>
  <div
    ref="zone"
    class="group relative shrink-0"
    :class="compact ? 'size-16' : 'size-23'"
    data-testid="picture-square"
    @dragover.prevent
    @drop.prevent="art.drop($event.dataTransfer)"
  >
    <!-- Low art (#1179): nothing of the picture is fetched until this is pressed. -->
    <AppButton
      v-if="art.lowArt.value && (art.nook.value || art.still.value)"
      variant="dashed"
      size="xs"
      :icon="IconImage"
      label="Picture"
      @click="open = true"
    />

    <AppButton
      v-else-if="art.hasPicture.value"
      variant="picture"
      size="picture"
      class="size-full"
      :aria-label="art.nook.value ? `Play the Book Nook of ${art.name.value}` : `Open the picture of ${art.name.value}`"
      @click="open = true"
    >
      <FocalImage
        v-if="art.still.value"
        :src="art.still.value"
        :alt="art.name.value"
        format="square"
        :render-width="200"
        :focal-point="null"
      />
      <span
        v-if="art.nook.value"
        class="absolute bottom-1 right-1 flex size-6 items-center justify-center rounded-full bg-card/90 text-foreground"
        data-testid="play-badge"
        aria-hidden="true"
      >
        <IconPlay class="size-3" />
      </span>
    </AppButton>

    <MenuPopover v-if="!art.hasPicture.value" label="Add picture">
      <template #trigger="{ toggle }">
        <AppButton
          variant="dashed"
          size="xs"
          class="size-full flex-col"
          :icon="IconImage"
          label="Add picture"
          :loading="art.isUploading.value || art.isGenerating.value"
          @click="toggle"
        />
      </template>
      <template #default="{ close }">
        <AtlasPictureMenu :art="art" :close="close" />
      </template>
    </MenuPopover>

    <!-- A picture that is there is changed from the corner (or from the opened picture). -->
    <MenuPopover v-else-if="art.replaceable.value" label="Change picture">
      <template #trigger="{ toggle }">
        <AppButton
          variant="subtle"
          size="icon-xs"
          class="absolute right-1 top-1 bg-card/90 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          :icon="IconEdit"
          aria-label="Change picture"
          :loading="art.isUploading.value || art.isGenerating.value"
          @click="toggle"
        />
      </template>
      <template #default="{ close }">
        <AtlasPictureMenu :art="art" :close="close" />
      </template>
    </MenuPopover>

    <AtlasPictureDialog :art="art" :open="open" @close="open = false" />
    <input :ref="bindInput" type="file" accept="image/*" class="hidden" @change="onFile" />
    <ArtPickerModal
      v-if="art.libraryOpen.value"
      show
      @select="pickFromLibrary"
      @close="art.libraryOpen.value = false"
    />
    <RefinePictureDialog
      v-if="art.imageUrl.value"
      :open="art.refineOpen.value"
      :picture-url="art.imageUrl.value"
      bucket="location-images"
      ai-kind="location"
      :target-id="art.location.value?.id"
      @close="art.refineOpen.value = false"
      @refined="art.replace($event)"
    />
    <PictureIlluminator
      v-if="art.illuminating.value && art.illuminable.value"
      :src="art.illuminable.value"
      name="this picture"
      :campaign-id="campaign.activeCampaignId"
      done-label="Done, use this picture"
      @done="onIlluminated"
      @cancel="art.illuminating.value = false"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * The 92px square in the details card (design 13, frames 03, 12 and 13): the place's identity, never its map. Its
 * states are a picture (click opens it large), a Book Nook still with a play badge, in low art a "Picture" button,
 * an empty frame for an AI picture this viewer hides, and "Add picture" where there is none. It also hosts what
 * the picture opens: the dialog, the file picker, the art library, Refine and the Illuminator. The writing card
 * mounts the same square.
 */
import { ref, useTemplateRef, type ComponentPublicInstance } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import RefinePictureDialog from "@/components/common/entity/RefinePictureDialog.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import ArtPickerModal from "@/components/common/overlays/ArtPickerModal.vue";
import MenuPopover from "@/components/common/overlays/MenuPopover.vue";
import AtlasPictureDialog from "@/components/locations/atlas/AtlasPictureDialog.vue";
import AtlasPictureMenu from "@/components/locations/atlas/AtlasPictureMenu.vue";
import type { PlaceArt } from "@/composables/locations/usePlaceArt";
import { isImageFile, usePasteFiles } from "@/composables/usePasteFiles";
import PictureIlluminator from "@/illuminator/public/components/PictureIlluminator.vue";
import { IconEdit, IconImage, IconPlay } from "@/lib/icons";
import { useCampaignStore } from "@/stores/campaign";

const { art, compact = false } = defineProps<{
  art: PlaceArt;
  /** The phone sheet's 4rem square (frames 17 and 18) instead of the card's 92px one. */
  compact?: boolean;
}>();

const open = ref(false);
const campaign = useCampaignStore();

usePasteFiles(useTemplateRef<HTMLElement>("zone"), ([file]) => void art.upload(file), { accept: isImageFile });

function bindInput(el: Element | ComponentPublicInstance | null) {
  art.fileInput.value = el instanceof HTMLInputElement ? el : null;
}

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  input.value = "";
  await art.fileChosen(file);
}

function pickFromLibrary(url: string) {
  art.libraryOpen.value = false;
  art.replace(url);
}

function onIlluminated(url: string) {
  art.illuminating.value = false;
  art.replace(url);
}
</script>
