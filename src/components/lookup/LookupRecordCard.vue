<template>
  <p class="text-body" :class="detail ? 'text-foreground' : 'italic text-muted-foreground'">
    {{ detail || "Open its page to read it." }}
  </p>
</template>

<script setup lang="ts">
/** A record with no reading of its own here: the line the search found it by. */
defineProps<{ detail?: string | null }>();
</script>
