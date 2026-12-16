<template>
  <div class="mx-3 mt-2 rounded-md border border-primary/60 bg-primary/10 px-3 py-2 text-caption text-foreground" data-testid="sidebar-edit-banner">
    <p>Drag to reorder, hide what you never use. Every group is open while you edit.</p>
    <div class="mt-1.5 flex items-center gap-2">
      <AppButton variant="primary" size="xs" label="Done" @click="editing = false" />
      <AppButton variant="subtle" size="xs" label="Reset to default" aria-label="Reset order, hidden pages and folds to default" @click="reset" />
    </div>
  </div>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { useDmNavPrefs } from "@/composables/nav/useDmNavPrefs";

const { editing, reset } = useDmNavPrefs();
</script>
