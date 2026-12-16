<template>
  <!-- Desktop and tablet: the body of the right-hand dock (SideDock). Kept alive while another tab has the dock, so a half-written question survives a tab switch. -->
  <Teleport v-if="docked" to="#side-dock-body" defer>
    <div v-show="ui.open" class="flex min-h-0 flex-1 flex-col" aria-label="Familiar" data-testid="ask-panel">
      <slot :docked="true" />
    </div>
  </Teleport>

  <!-- Phones: a sheet above the bottom nav; while the on-screen keyboard is up, from the status bar to the keyboard, over the nav. -->
  <template v-if="isMobile">
    <!-- The sheet takes its place in the modal stack: above a modal it was opened from, below anything opened from inside it (a confirm, the paywalls, the report form). -->
    <div v-if="ui.open" class="fixed inset-0 bg-black/40" :style="{ zIndex: sheetZ ?? undefined }" @click="ui.closePanel()" />
    <div
      v-if="ui.open"
      :class="['fixed bottom-[calc(4rem+env(safe-area-inset-bottom)+var(--dock-bottom,0px))] inset-x-0 flex flex-col rounded-t-2xl border-t border-border bg-card', fullSheet ? 'top-[calc(env(safe-area-inset-top)+0.5rem)]' : 'h-[65vh]']"
      :style="[{ zIndex: sheetZ ?? undefined }, keyboard.sheetStyle.value]"
      role="dialog"
      aria-label="Familiar"
      data-testid="ask-panel"
    >
      <slot :docked="false" />
    </div>
  </template>
</template>

<script setup lang="ts">
/**
 * Where a Familiar stands: in the side dock, or on a phone as a sheet. The DM's panel (`AskPanel`) and the player's
 * (`PlayerFamiliarPanel`) both sit in it; only one of them is mounted at a time (one layout each).
 */
import { computed } from "vue";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useKeyboardSheet } from "@/composables/useKeyboardSheet";
import { useSideDockOpen } from "@/composables/layout/useSideDockOpen";
import { useModalStack } from "@/components/common/overlays/modalStack";
import { useAskUiStore } from "@/stores/ui/ask";

const { fullSheet = false } = defineProps<{
  /** On a phone, the sheet takes the whole height. */
  fullSheet?: boolean;
}>();

const ui = useAskUiStore();
const isMobile = useIsMobile();
const sheetZ = useModalStack(() => isMobile.value && ui.open);
const keyboard = useKeyboardSheet();
const dockOpen = useSideDockOpen();
const docked = computed(() => !isMobile.value && dockOpen.value);
</script>
