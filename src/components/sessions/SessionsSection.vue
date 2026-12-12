<template>
  <section :aria-labelledby="headingId" class="space-y-2">
    <h2 :id="headingId" class="text-label-lg font-semibold uppercase text-muted-foreground">{{ title }}</h2>
    <slot />
  </section>
</template>

<script setup lang="ts">
import { useId } from "vue";

/** One headed band of the Sessions timeline: Upcoming, Now, Played. */
defineProps<{ title: string }>();

const headingId = useId();
</script>
