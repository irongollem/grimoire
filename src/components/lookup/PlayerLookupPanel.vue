<template>
  <!-- A sidebar layout: the box and the Search tab of the side dock. -->
  <LookupSurface v-if="inDock" ref="surface" v-model:query="query" docked title="Search" :source="source">
    <template #detail>
      <PlayerLookupDetail v-if="lookup.playerSubject" class="p-3" :row="lookup.playerSubject" @back="lookup.clearSubject()" />
    </template>
  </LookupSurface>

  <!-- Phones and tablets: the whole screen. -->
  <LookupSheet v-else-if="sheet" title="Search" full-height @close="lookup.closePanel()">
    <LookupSurface ref="surface" v-model:query="query" title="Search" :source="source" @leave="lookup.closePanel()">
      <template #detail>
        <PlayerLookupDetail
          v-if="lookup.playerSubject"
          class="p-3"
          :row="lookup.playerSubject"
          @back="lookup.clearSubject()"
          @navigate="lookup.closePanel()"
        />
      </template>
    </LookupSurface>
  </LookupSheet>

  <PlayerLookupReads v-if="readsWanted" :query="query" @read="records = $event" />
</template>

<script setup lang="ts">
/**
 * A player's Search (#1437 y5), mounted by the player layout when first asked for: the side dock's Search tab where
 * there is a sidebar, else a full-height sheet. It keeps what is typed while shut (a transient search, so not a store).
 */
import { computed, defineAsyncComponent, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch, type Ref } from "vue";
import LookupSheet from "@/components/lookup/LookupSheet.vue";
import LookupSurface from "@/components/lookup/LookupSurface.vue";
import PlayerLookupReads from "@/components/lookup/PlayerLookupReads.vue";
import { useSideDockOpen } from "@/composables/layout/useSideDockOpen";
import type { PlayerRecords } from "@/composables/search/usePlayerLookupReads";
import { usePlayerLookupSource } from "@/composables/search/usePlayerLookupSource";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useLookupUiStore } from "@/stores/ui/lookup";

const PlayerLookupDetail = defineAsyncComponent(() => import("@/components/lookup/PlayerLookupDetail.vue"));

const { docked = false } = defineProps<{
  /** The layout has a sidebar, so Search lives in the side dock (`SideDock`'s `lookupDocked`). */
  docked?: boolean;
}>();

const lookup = useLookupUiStore();
const isMobile = useIsMobile();
const dockOpen = useSideDockOpen();
const asDock = computed(() => docked && !isMobile.value);
const inDock = computed(() => asDock.value && dockOpen.value);
const sheet = computed(() => !asDock.value && lookup.open);

const query = ref("");
const records = shallowRef<PlayerRecords | null>(null);
const readsWanted = computed(() => (inDock.value || sheet.value) && query.value.trim().length >= 2);
const source = (typed: Ref<string>) => usePlayerLookupSource(typed, records);

// The buttons ask for the box; it is only there once the panel has drawn.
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
</script>
