<template>
  <div class="relative aspect-square w-full overflow-hidden rounded-lg bg-muted">
    <model-viewer
      v-if="ready"
      :src="src"
      :poster="shownArt(poster) ?? undefined"
      :alt="alt ?? 'Miniature preview'"
      auto-rotate
      camera-controls
      loading="eager"
      reveal="auto"
      class="aspect-square h-full w-full"
    />
    <div v-else class="flex h-full w-full items-center justify-center">
      <img v-if="shownArt(poster)" :src="shownArt(poster)!" :alt="alt ?? ''" class="h-full w-full object-cover opacity-60" />
      <BannerLoader v-else class="h-8" />
    </div>
  </div>
</template>

<script setup lang="ts">
import BannerLoader from "@/components/brand/BannerLoader.vue";
import { onMounted, ref } from "vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";

const { src, poster, alt } = defineProps<{
  src: string;
  poster?: string;
  alt?: string;
}>();

const { shownArt } = useHideAiArt();

const ready = ref(false);

// Lazy chunk — @google/model-viewer only loads when a preview is actually shown.
onMounted(async () => {
  await import("@google/model-viewer");
  ready.value = true;
});
</script>
