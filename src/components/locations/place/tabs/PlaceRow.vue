<template>
  <!-- One line of a drawer (design 13, frame 03): a dot, the name, and what it is at the right. -->
  <AppButton
    variant="menu"
    size="sm"
    block
    :to="to"
    class="gap-2 rounded-none border-b border-border px-0.5 py-1.5 text-body"
  >
    <span v-if="dot" class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: dot }" aria-hidden="true" />
    <span class="min-w-0 flex-1 text-left">
      <span class="block truncate" :class="dim && 'opacity-50'">{{ name }}</span>
      <span v-if="sub" class="block truncate text-caption-sm text-muted-foreground">{{ sub }}</span>
    </span>
    <slot />
    <span v-if="meta" class="max-w-44 shrink-0 truncate text-caption text-muted-foreground">{{ meta }}</span>
  </AppButton>
</template>

<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";

const { name, dot, meta, sub, to, dim = false } = defineProps<{
  name: string;
  /** A colour for the leading dot. */
  dot?: string;
  meta?: string;
  sub?: string;
  /** A row that goes somewhere; without it the row is a button and emits `click`. */
  to?: RouteLocationRaw;
  dim?: boolean;
}>();
</script>
