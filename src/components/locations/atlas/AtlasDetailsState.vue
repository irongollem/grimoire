<template>
  <!-- The details card while its place is on the way, or cannot be had. -->
  <div v-if="loading" role="status" class="flex flex-col gap-4">
    <span class="sr-only">Loading…</span>
    <SkeletonBlock class="h-8 w-1/2" />
    <SkeletonBlock class="h-48 w-full" />
    <SkeletonBlock class="h-4 w-full" />
    <SkeletonBlock class="h-4 w-4/5" />
  </div>
  <EmptyState
    v-else-if="failed"
    title="Could not open this place"
    description="Reload the Atlas, or pick the place again."
  />
  <slot v-else />
</template>

<script setup lang="ts">
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";

defineProps<{ loading: boolean; failed: boolean }>();
</script>
