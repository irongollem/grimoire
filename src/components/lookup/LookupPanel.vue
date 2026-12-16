<template>
  <!-- Desktop and tablet: the box and the third tab of the right-hand dock (SideDock). -->
  <LookupSurface v-if="canLookUp && docked" ref="surface" v-model:query="query" docked :source="useDmLookupSource" @run="run">
    <template #detail>
      <LookupDetail v-if="lookup.subject" class="p-3" :subject="lookup.subject" @back="lookup.clearSubject()" />
    </template>
  </LookupSurface>

  <!-- Phones: a sheet above the bottom nav. -->
  <LookupSheet v-else-if="sheet" title="Look up" @close="lookup.closePanel()">
    <LookupSurface ref="surface" v-model:query="query" :source="useDmLookupSource" @run="run" @leave="lookup.closePanel()">
      <template #detail>
        <LookupDetail v-if="lookup.subject" class="p-3" :subject="lookup.subject" @back="lookup.clearSubject()" @navigate="lookup.closePanel()" />
      </template>
    </LookupSurface>
  </LookupSheet>

  <SessionStartDialog v-model:open="confirmOpen" :pending="pending" @confirm="confirmStart" />
</template>

<script setup lang="ts">
/**
 * Look up (#1437), mounted by the layout beside the side dock. It keeps what is typed while the dock is shut (a
 * transient search, so not a store), places the surface, and carries out the actions found in it.
 */
import { computed, defineAsyncComponent, nextTick, onMounted, ref, useTemplateRef, watch } from "vue";
import SessionStartDialog from "@/components/layout/SessionStartDialog.vue";
import LookupSheet from "@/components/lookup/LookupSheet.vue";
import LookupSurface from "@/components/lookup/LookupSurface.vue";
import type { StartSessionOptions } from "@/composables/campaign/useCampaignSession";
import { useCanLookUp } from "@/composables/layout/useCanLookUp";
import { useSideDockOpen } from "@/composables/layout/useSideDockOpen";
import { useDmLookupSource } from "@/composables/search/useDmLookupSource";
import { useSessionActions } from "@/composables/sessions/useSessionActions";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useConfirm } from "@/composables/useConfirm";
import type { LookupCommand } from "@/lib/search/lookupCommands";
import { rerollInitiativeConfirm } from "@/lib/encounters/rerollInitiativeConfirm";
import { useQuickCreate } from "@/quickCreate/public/useQuickCreate";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useLookupUiStore } from "@/stores/ui/lookup";

// The readers (spell, monster, item and NPC sheets) load when something is first read, not with every page.
const LookupDetail = defineAsyncComponent(() => import("@/components/lookup/LookupDetail.vue"));

const lookup = useLookupUiStore();
const isMobile = useIsMobile();
const dockOpen = useSideDockOpen();
const docked = computed(() => !isMobile.value && dockOpen.value);
const canLookUp = useCanLookUp();
const sheet = computed(() => canLookUp.value && isMobile.value && lookup.open);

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
