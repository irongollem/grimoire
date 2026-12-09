<script setup lang="ts">
/**
 * An image tipped onto the page. No source, no plate: a missing picture leaves nothing behind, never a broken
 * box. Every picture is shown whole: a plate never crops, and one that opens an entry is sized to its page by
 * the stylesheet. Pins and other overlays come in through the default slot.
 */
import { computed } from "vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";

type PlateShape = "portrait" | "square" | "whole";

const {
  src,
  alt,
  shape = "whole",
  caption = null,
} = defineProps<{
  src: string | null;
  alt: string;
  shape?: PlateShape;
  caption?: string | null;
}>();

// Hide AI art (#1178): an AI picture leaves no plate behind, like a missing one.
const { shownArt } = useHideAiArt();
const shown = computed(() => shownArt(src));
</script>

<template>
  <figure v-if="shown" :class="['book-plate', `book-plate-${shape}`, shape === 'portrait' && 'book-plate-narrow']">
    <div class="book-plate-frame">
      <div class="book-plate-inner">
        <img :src="shown ?? undefined" :alt="alt" loading="lazy" />
        <slot />
      </div>
    </div>
    <figcaption v-if="caption" class="book-caption">{{ caption }}</figcaption>
  </figure>
</template>
