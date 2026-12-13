<template>
  <span class="hero-face" :class="{ 'is-faded': faded, 'is-unplayed': unplayed }" aria-hidden="true">
    <span>{{ name.charAt(0) }}</span>
    <FocalImage v-if="portraitUrl" class="absolute inset-0" record :src="portraitUrl" :focal-point="portraitFocalPoint" format="token" />
  </span>
</template>

<script setup lang="ts">
import FocalImage from "@/components/common/media/FocalImage.vue";

/** A hero's round face in "who is here"; the caller sizes it. */
const { name, portraitUrl, portraitFocalPoint, faded, unplayed } = defineProps<{
  name: string;
  portraitUrl: string | null;
  portraitFocalPoint: { x: number; y: number } | null;
  faded: boolean;
  unplayed: boolean;
}>();
</script>

<style scoped>
@reference "@/assets/main.css";

.hero-face {
  @apply relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted text-caption-sm text-muted-foreground;
}
/* Nobody to be here or away: the AI plays the hero, or no one has claimed it. */
.hero-face.is-unplayed {
  @apply border-dashed border-muted-foreground;
}
.hero-face.is-faded {
  @apply opacity-35 grayscale;
}
</style>
