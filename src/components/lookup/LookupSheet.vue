<template>
  <div class="fixed inset-0 bg-black/40" :style="{ zIndex: sheetZ ?? undefined }" @click="emit('close')" />
  <!-- While the on-screen keyboard is up the sheet runs from the status bar to the keyboard (`sheetStyle`). -->
  <div
    class="fixed inset-x-0 flex flex-col bg-card"
    :class="
      fullHeight
        ? 'top-0 bottom-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
        : 'top-[calc(env(safe-area-inset-top)+0.5rem)] bottom-[calc(4rem+env(safe-area-inset-bottom)+var(--dock-bottom,0px))] rounded-t-2xl border-t border-border'
    "
    :style="[{ zIndex: sheetZ ?? undefined }, keyboard.sheetStyle.value]"
    role="dialog"
    :aria-label="title"
    data-testid="lookup-sheet"
  >
    <div class="flex shrink-0 items-center justify-between gap-2 px-3.5 pt-2">
      <h2 class="text-label-lg font-semibold text-foreground">{{ title }}</h2>
      <AppButton
        variant="ghost"
        size="icon-sm"
        :class="fullHeight ? 'min-h-11 min-w-11' : ''"
        :icon="IconClose"
        icon-size="md"
        aria-label="Close"
        data-testid="lookup-close"
        @click="emit('close')"
      />
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
/** The sheet a search stands in where there is no side dock (#1437): backdrop, title and the way out. */
import AppButton from "@/components/common/controls/AppButton.vue";
import { useModalStack } from "@/components/common/overlays/modalStack";
import { useKeyboardSheet } from "@/composables/useKeyboardSheet";
import { IconClose } from "@/lib/icons";

const { title, fullHeight = false } = defineProps<{
  title: string;
  /** The whole screen, instead of the room above the bottom bar. */
  fullHeight?: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const sheetZ = useModalStack(() => true);
const keyboard = useKeyboardSheet();
</script>
