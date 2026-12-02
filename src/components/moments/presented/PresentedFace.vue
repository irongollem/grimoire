<template>
  <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto" data-presented-face>
    <!-- Never taller than half the screen, so the name and the line under it are in view on a phone. -->
    <div class="mx-auto w-[min(100%,20rem,40dvh)]">
      <PortraitOnRequest v-if="lowArt" :src="face.portrait" :alt="face.name" />
      <div v-else class="aspect-4/5 w-full overflow-hidden rounded-sm border border-border bg-muted">
        <FocalImage :src="face.portrait" :alt="face.name" format="portrait" :focal-point="face.focalPoint" :placeholder="placeholder" record />
      </div>
    </div>
    <h2 class="text-balance break-words text-center text-heading font-bold uppercase tracking-wider text-foreground" data-presented-name>{{ face.name }}</h2>
    <div class="flex items-center justify-center gap-2" aria-hidden="true">
      <span class="h-px w-20 bg-border" /><span class="h-1.5 w-1.5 bg-primary" /><span class="h-px w-20 bg-border" />
    </div>
    <p v-if="face.line" class="text-center text-body italic text-muted-foreground">{{ face.line }}</p>
    <RichTextViewer v-if="face.description" :content="face.description" />
  </div>
</template>

<script setup lang="ts">
/** The picture, name and what the player knows of a presented person or place (#1299). Layout only. */
import FocalImage from "@/components/common/media/FocalImage.vue";
import PortraitOnRequest from "@/components/common/media/PortraitOnRequest.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import { useLowArt } from "@/composables/useLowArt";
import type { PresentedFace } from "@/lib/moments/presentedCard";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";

const { face, kind } = defineProps<{ face: PresentedFace; kind: "npc" | "location" }>();

const { lowArt } = useLowArt();
const placeholder = placeholderUrl(kind);
</script>
