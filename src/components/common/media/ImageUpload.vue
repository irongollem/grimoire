<template>
  <div ref="root" class="relative">
    <!-- No image: dashed drop zone — label activates file input natively (iOS-safe) -->
    <label
      v-if="!imageUrl"
      :for="inputId"
      class="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed transition-colors"
      :class="[
        aspectClass,
        dragOver
          ? 'border-primary/70 bg-primary/5 text-primary'
          : 'border-border text-muted-foreground hover:border-primary/50 hover:text-foreground',
        isUploading ? 'opacity-50 pointer-events-none cursor-default' : 'cursor-pointer',
      ]"
      @dragenter.prevent
      @dragover.prevent="dragOver = true"
      @dragleave.self="dragOver = false"
      @drop.prevent="onDrop"
    >
      <IconAddImage class="h-7 w-7" />
      <span class="text-caption italic text-center px-2">
        {{ isUploading ? "Uploading…" : placeholder }}
      </span>
      <span v-if="armed" class="text-label text-primary">or paste it ({{ pasteKey }})</span>
    </label>

    <!-- Image + focal point picker -->
    <template v-else-if="showFocalPoint">
      <div
        class="rounded-lg transition-shadow"
        :class="dragOver ? 'ring-2 ring-primary/70' : ''"
        @dragenter.prevent
        @dragover.prevent="dragOver = true"
        @dragleave.self="dragOver = false"
        @drop.prevent="onDrop"
      >
        <FocalPointPicker
          :src="imageUrl"
          v-model="focalPoint"
        />
        <div class="flex items-center gap-3 mt-1.5">
          <label
            :for="inputId"
            class="text-label text-muted-foreground hover:text-foreground transition-colors"
            :class="isUploading ? 'opacity-50 pointer-events-none cursor-default' : 'cursor-pointer'"
          >
            {{ isUploading ? "Uploading…" : armed ? `Change, or ${pasteKey}` : "Change image" }}
          </label>
          <span class="text-muted-foreground/40 text-xs">·</span>
          <button
            type="button"
            class="text-label text-destructive hover:opacity-80 transition-opacity"
            @click="removeImage"
          >
            Remove
          </button>
        </div>
      </div>
    </template>

    <!-- Image, no focal point: overlay label on thumbnail -->
    <template v-else>
      <div
        class="relative rounded-lg border overflow-hidden group transition-colors"
        :class="[
          aspect !== 'auto' ? aspectClass : '',
          dragOver ? 'border-primary/70' : 'border-border hover:border-primary/50',
        ]"
        @dragenter.prevent
        @dragover.prevent="dragOver = true"
        @dragleave.self="dragOver = false"
        @drop.prevent="onDrop"
      >
        <!-- Hide AI art (#1178): a hidden picture is an empty frame here; Change and Remove still work and the stored URL is untouched. -->
        <img v-if="shownArt(imageUrl)" :src="shownArt(imageUrl) ?? undefined" alt="" :class="aspect === 'auto' ? 'w-full h-auto block' : 'w-full h-full object-cover'" />
        <div v-else class="bg-muted" :class="aspect === 'auto' ? 'min-h-24' : 'size-full'" />
        <label
          v-if="!isUploading"
          :for="inputId"
          class="absolute inset-0 cursor-pointer bg-black/50 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
        >
          <span class="text-caption text-white italic">{{ armed ? `Change, or paste (${pasteKey})` : "Change" }}</span>
        </label>
        <div v-else class="absolute inset-0 bg-black/50 flex items-center justify-center">
          <span class="text-caption text-white italic">Uploading…</span>
        </div>
        <AiImageBadge v-if="shownArt(imageUrl)" :src="imageUrl" />
      </div>
      <button
        type="button"
        class="mt-1 text-label text-muted-foreground/50 hover:text-destructive transition-colors"
        @click="removeImage"
      >
        Remove
      </button>
    </template>

    <p v-if="uploadError" class="text-destructive text-caption mt-1">{{ uploadError }}</p>

    <input
      :id="inputId"
      ref="fileInput"
      type="file"
      accept="image/*"
      class="sr-only top-0! left-0!"
      :disabled="isUploading"
      @change="onFileSelected"
    />
  </div>
</template>

<script setup lang="ts">
import { releaseStoredUrls, type BucketId } from "@/lib/storage";
import { ref, computed, useId, onBeforeUnmount } from "vue";
import { reportHandledError } from "@/lib/observability/sentry";
import { IconAddImage } from '@/lib/icons';
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { useImageUpload } from "@/composables/useImageUpload";
import { isImageFile, pasteKeyLabel, usePasteFiles } from "@/composables/usePasteFiles";
import AiImageBadge from "../ai/AiImageBadge.vue";
import FocalPointPicker from "./FocalPointPicker.vue";

const imageUrl = defineModel<string | null>({ required: true });
const { shownArt } = useHideAiArt();
const focalPoint = defineModel<{ x: number; y: number } | null>("focalPoint", { default: null });
const {
  bucket,
  aspect = "portrait",
  showFocalPoint = false,
  placeholder = "Drop image or click to upload",
} = defineProps<{
  bucket: BucketId;
  aspect?: "portrait" | "landscape" | "square" | "auto";
  showFocalPoint?: boolean;
  placeholder?: string;
}>();

const inputId = useId();
const fileInput = ref<HTMLInputElement | null>(null);
const root = ref<HTMLElement | null>(null);
const dragOver = ref(false);
const { isUploading, uploadError, upload } = useImageUpload(bucket);

// Every file this field uploaded. A picture replaced before the form saved, or a form cancelled after an upload, is
// named by no row, so no trigger ever queues it. When the field goes away they are handed to the server in one call:
// it keeps any a saved row names and queues the rest behind its grace period, so this is safe after a save too (#1422).
const uploads = new Set<string>();
onBeforeUnmount(() => {
  releaseStoredUrls([...uploads]).catch((err: unknown) => reportHandledError(err, "imageUpload:release-unsaved"));
});
const pasteKey = pasteKeyLabel();
const { armed } = usePasteFiles(root, ([file]) => void handleFile(file), {
  accept: isImageFile,
  enabled: () => !isUploading.value,
});

const aspectClass = computed(() => {
  const map = { portrait: "aspect-3/4", landscape: "aspect-video", square: "aspect-square", auto: "min-h-24" } as const;
  return map[aspect];
});

async function handleFile(file: File) {
  const url = await upload(file);
  if (!url) return;
  uploads.add(url);
  // The field only changes its value. A saved picture is released by the
  // server once the saved row stops naming it, so Cancel stays safe (#1422).
  imageUrl.value = url;
  if (showFocalPoint) focalPoint.value = null;
}

async function onFileSelected(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    await handleFile(file);
  } finally {
    if (fileInput.value) fileInput.value.value = "";
  }
}

async function onDrop(e: DragEvent) {
  dragOver.value = false;

  // Case 1: file dragged from OS
  const file = e.dataTransfer?.files?.[0];
  if (file?.type.startsWith("image/")) {
    await handleFile(file);
    return;
  }

  // Case 2: image element dragged from another browser tab/window
  // dataTransfer.files is empty in this case; the URL lives in text/uri-list
  const uriList = e.dataTransfer?.getData("text/uri-list") ?? "";
  const url = uriList.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
  if (!url) return;

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (!blob.type.startsWith("image/")) throw new Error("Not an image");
    const filename = url.split("/").pop()?.split("?")[0] || "image";
    await handleFile(new File([blob], filename, { type: blob.type }));
  } catch {
    uploadError.value = "Can't fetch this image directly. Save it to disk first, then drag the file";
  }
}

function removeImage() {
  imageUrl.value = null;
  if (showFocalPoint) focalPoint.value = null;
}
</script>
