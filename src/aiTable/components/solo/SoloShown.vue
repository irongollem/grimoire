<template>
  <!-- A handout slid across the table: it is the player's now, and it opens in the reader. -->
  <div v-if="shown.kind === 'handout'" class="my-3 flex items-center gap-3 border border-border bg-card px-4 py-3" data-testid="solo-shown-handout">
    <component :is="IconScrollText" class="size-6 shrink-0 text-muted-foreground" aria-hidden="true" />
    <div class="flex min-w-0 flex-1 flex-col">
      <span class="text-caption uppercase tracking-wide text-muted-foreground">A handout</span>
      <span class="truncate text-label-lg font-semibold text-foreground">{{ shown.title }}</span>
    </div>
    <AppButton :to="`/play/handouts/${shown.id}`" variant="outline" size="md" label="Read it" />
  </div>

  <!-- A place handed over: it is among the player's places now, with its map and its nook when the story gave them. -->
  <div v-else-if="shown.kind === 'place'" class="my-3 flex items-center gap-3 border border-border bg-card px-4 py-3" data-testid="solo-shown-place">
    <img v-if="shownUrl" :src="shownUrl" :alt="shown.title" loading="lazy" class="size-14 shrink-0 border border-border bg-card object-cover p-0.5" />
    <component :is="IconMap" v-else class="size-6 shrink-0 text-muted-foreground" aria-hidden="true" />
    <div class="flex min-w-0 flex-1 flex-col">
      <span class="text-caption uppercase tracking-wide text-muted-foreground">A place{{ placeHints }}</span>
      <span class="truncate text-label-lg font-semibold text-foreground">{{ shown.title }}</span>
    </div>
    <AppButton :to="{ path: '/play/atlas', query: { open: shown.id } }" variant="outline" size="md" label="Open in your places" />
  </div>

  <!-- A picture held up: the campaign's own art of who or what the party is looking at. -->
  <figure v-else-if="shownUrl" class="my-3 flex flex-col items-start gap-1.5" data-testid="solo-shown-picture">
    <button
      ref="thumb"
      type="button"
      class="block max-w-full cursor-zoom-in"
      :aria-label="`Look closer at ${shown.title}`"
      @click="open"
    >
      <img :src="shownUrl" :alt="shown.title" loading="lazy" class="block max-h-72 w-auto max-w-full border border-border bg-card object-contain p-1" />
    </button>
    <figcaption class="text-caption text-muted-foreground">{{ shown.title }}</figcaption>
    <ImageLightbox v-if="opened" :src="shownUrl" :alt="shown.title" :origin="origin" @close="opened = false" />
  </figure>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import AppButton from "@/components/common/controls/AppButton.vue";
import ImageLightbox from "@/components/common/overlays/ImageLightbox.vue";
import { IconMap, IconScrollText } from "@/lib/icons";
import type { Shown } from "@edge-shared/agent/show.ts";

/**
 * Something the Dungeon Master put in front of the player (#1021): a handout handed over, or a picture shown. The
 * picture's button is a bare frame around the image, with no control chrome of its own.
 */
const props = defineProps<{ shown: Shown }>();

// Hide AI art (#1178): a place with an AI picture shows its icon, and a picture held up that is AI-made is not drawn.
const { shownArt } = useHideAiArt();
const shownUrl = computed(() => (props.shown.kind === "handout" ? null : shownArt(props.shown.url)));

/** "with a map", "with a nook" after the eyebrow: what the place brings along, said small. */
const placeHints = computed(() => {
  if (props.shown.kind !== "place") return "";
  const hints = [...(props.shown.hasMap ? ["map"] : []), ...(props.shown.hasNook ? ["nook"] : [])];
  return hints.length === 0 ? "" : ` with a ${hints.join(" and a ")}`;
});

const thumb = ref<HTMLElement | null>(null);
const opened = ref(false);
const origin = ref<DOMRect | null>(null);
function open(): void {
  origin.value = thumb.value ? thumb.value.getBoundingClientRect() : null;
  opened.value = true;
}
</script>
