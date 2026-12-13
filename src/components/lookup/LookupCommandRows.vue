<template>
  <div>
    <div v-if="heading" class="px-3 py-1.5 text-eyebrow uppercase text-muted-foreground">{{ heading }}</div>
    <AppButton
      v-for="(row, i) in rows"
      :key="row.id"
      variant="menu"
      size="body"
      block
      class="w-full gap-3 text-left"
      :class="[touch ? 'min-h-11' : '', i === focusedIndex ? 'bg-secondary/60' : '']"
      @click="emit('pick', i)"
      @mouseenter="emit('hover', i)"
    >
      <span class="min-w-0 flex-1 truncate">{{ row.label }}</span>
      <span v-if="row.note" class="max-w-1/2 shrink-0 truncate text-caption text-muted-foreground">{{ row.note }}</span>
    </AppButton>
  </div>
</template>

<script setup lang="ts">
/** One block of Look up's rows that are not search hits: conditions, pages and actions (#1437). */
import AppButton from "@/components/common/controls/AppButton.vue";

const {
  rows,
  heading = null,
  focusedIndex = -1,
  touch = false,
} = defineProps<{
  rows: { id: string; label: string; note: string | null }[];
  heading?: string | null;
  /** The keyboard-highlighted row of this block; anything outside it highlights none. */
  focusedIndex?: number;
  touch?: boolean;
}>();

const emit = defineEmits<{ pick: [index: number]; hover: [index: number] }>();
</script>
