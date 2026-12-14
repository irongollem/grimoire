<template>
  <!-- Desktop and tablet: the box and the third tab of the right-hand dock (SideDock). -->
  <LookupSurface v-if="canLookUp && docked" ref="surface" v-model:query="query" docked @run="run" />

  <!-- Phones: a sheet above the bottom nav; while the on-screen keyboard is up, from the status bar to the keyboard. -->
  <template v-else-if="sheet">
    <div class="fixed inset-0 bg-black/40" :style="{ zIndex: sheetZ ?? undefined }" @click="lookup.closePanel()" />
    <div
      class="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+0.5rem)] bottom-[calc(4rem+env(safe-area-inset-bottom)+var(--dock-bottom,0px))] flex flex-col rounded-t-2xl border-t border-border bg-card"
      :style="[{ zIndex: sheetZ ?? undefined }, keyboard.sheetStyle.value]"
      role="dialog"
      aria-label="Look up"
      data-testid="lookup-sheet"
    >
      <div class="flex shrink-0 items-center justify-between gap-2 px-3.5 pt-2">
        <h2 class="text-label-lg font-semibold text-foreground">Look up</h2>
        <AppButton variant="ghost" size="icon-sm" :icon="IconClose" icon-size="md" aria-label="Close" data-testid="lookup-close" @click="lookup.closePanel()" />
      </div>
      <LookupSurface ref="surface" v-model:query="query" @run="run" @leave="lookup.closePanel()" />
    </div>
  </template>

  <SessionStartDialog v-model:open="confirmOpen" :pending="pending" @confirm="confirmStart" />
</template>

<script setup lang="ts">
/**
 * Look up (#1437), mounted by the layout beside the side dock. It keeps what is typed while the dock is shut (a
 * transient search, so not a store), places the surface, and carries out the actions found in it.
 */
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useModalStack } from "@/components/common/overlays/modalStack";
import SessionStartDialog from "@/components/layout/SessionStartDialog.vue";
import LookupSurface from "@/components/lookup/LookupSurface.vue";
import type { StartSessionOptions } from "@/composables/campaign/useCampaignSession";
import { useCanLookUp } from "@/composables/layout/useCanLookUp";
import { useSideDockOpen } from "@/composables/layout/useSideDockOpen";
import { useSessionActions } from "@/composables/sessions/useSessionActions";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useConfirm } from "@/composables/useConfirm";
import { useKeyboardSheet } from "@/composables/useKeyboardSheet";
import { IconClose } from "@/lib/icons";
import type { LookupCommand } from "@/lib/search/lookupCommands";
import { rerollInitiativeConfirm } from "@/lib/encounters/rerollInitiativeConfirm";
import { useQuickCreate } from "@/quickCreate/public/useQuickCreate";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useLookupUiStore } from "@/stores/ui/lookup";

const lookup = useLookupUiStore();
const isMobile = useIsMobile();
const dockOpen = useSideDockOpen();
const docked = computed(() => !isMobile.value && dockOpen.value);
const canLookUp = useCanLookUp();
const sheet = computed(() => canLookUp.value && isMobile.value && lookup.open);
const sheetZ = useModalStack(() => sheet.value);
const keyboard = useKeyboardSheet();

const query = ref("");

// The hotkey and the buttons ask for the box; it is only there once the panel has drawn.
const surface = useTemplateRef<InstanceType<typeof LookupSurface>>("surface");
watch(
  () => lookup.focusRequest,
  async () => {
    await nextTick();
    surface.value?.focus();
  },
);
// The panel loads on first use, so the request that opened it came before it existed.
onMounted(() => {
  if (lookup.focusRequest) surface.value?.focus();
});

const { pending, startSession, endSession } = useSessionActions();
const { confirm } = useConfirm();
const quickCreate = useQuickCreate();
const encounterRun = useEncounterRunStore();
const confirmOpen = ref(false);

async function run(name: NonNullable<LookupCommand["run"]>) {
  if (isMobile.value) lookup.closePanel();
  if (name === "start-session") confirmOpen.value = true;
  else if (name === "end-session") await endSession();
  else if (name === "quick-create") quickCreate.open();
  else {
    const ask = rerollInitiativeConfirm(encounterRun.encounterName);
    if (await confirm(ask.message, ask.options)) encounterRun.reshuffleInitiative();
  }
}

async function confirmStart(options: StartSessionOptions) {
  confirmOpen.value = false;
  await startSession(options);
}
</script>
