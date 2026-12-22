<template>
  <AppButton variant="menu" size="body" block role="menuitem" :icon="IconUpload" label="Upload" @click="run(art.chooseFile)" />
  <AppButton
    v-if="art.canGenerate.value"
    variant="menu"
    size="body"
    block
    role="menuitem"
    :icon="IconGenerate"
    label="Generate"
    @click="run(art.generate)"
  />
  <AppButton variant="menu" size="body" block role="menuitem" :icon="IconImage" label="Paste" @click="run(art.pasteFromClipboard)" />
  <AppButton
    v-if="art.canStartNook.value"
    variant="menu"
    size="body"
    block
    role="menuitem"
    :icon="IconNavBookNook"
    label="Make a Book Nook"
    @click="run(art.makeNook)"
  />
</template>

<script setup lang="ts">
/** The rows "Add picture" opens (design 13, frame 13): Upload, Generate, Paste, Make a Book Nook. */
import AppButton from "@/components/common/controls/AppButton.vue";
import type { PlaceArt } from "@/composables/locations/usePlaceArt";
import { IconGenerate, IconImage, IconNavBookNook, IconUpload } from "@/lib/icons";

const { art, close } = defineProps<{ art: PlaceArt; close: (refocus: boolean) => void }>();

function run(action: () => unknown) {
  close(true);
  void action();
}
</script>
