<template>
  <div class="relative flex h-full min-h-0 flex-col" data-testid="play-layout">
    <slot name="bar" />

    <div class="relative flex min-h-0 flex-1">
      <aside v-if="showLeft" class="flex w-64 shrink-0 flex-col border-r border-border bg-card" :aria-label="leftLabel">
        <slot name="left" />
      </aside>

      <main class="relative min-w-0 flex-1">
        <slot name="map" />

        <!-- A slip: the card lies over the centre's right edge, so a portrait tablet keeps the map's width. -->
        <Transition v-if="cardMode === 'slip'" v-bind="railTransition()">
          <aside
            v-if="cardOpen"
            data-slip
            data-testid="play-card-slip"
            class="absolute inset-y-0 right-0 z-40 flex w-[min(22rem,calc(100%-3rem))] min-h-0 flex-col overflow-hidden border-l border-border bg-popover shadow-2xl"
            :aria-label="rightLabel"
          >
            <slot name="right" />
          </aside>
        </Transition>
      </main>

      <template v-if="cardMode === 'column' && cardOpen">
        <ResizeHandle @mousedown="startMouse" @touchstart="startTouch" />
        <aside class="flex min-h-0 shrink-0 flex-col overflow-hidden bg-card" :style="{ width: detailWidth + 'px' }" :aria-label="rightLabel">
          <slot name="right" />
        </aside>
      </template>

      <slot name="overlay" />
    </div>

    <slot name="foot" />

    <!-- Full: the card is the whole window (a phone). -->
    <Teleport v-if="cardMode === 'full'" to="body">
      <div
        v-if="cardOpen"
        class="fixed inset-0 z-50 flex flex-col bg-card pt-safe pb-safe"
        data-testid="play-card-full"
        role="dialog"
        :aria-label="rightLabel"
      >
        <slot name="right" />
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from "vue";
import ResizeHandle from "@/components/common/layout/ResizeHandle.vue";
import { useDetailResize } from "@/composables/encounters/useDetailResize";
import { railTransition } from "@/lib/motion";
import { useAppUiStore } from "@/stores/ui/app";

/**
 * The frame every Play screen shares (#1125 decision 9, frames 09 and 10): a bar, a list on the left, the map in the
 * middle and a card on the right, and the whole window. A fight (PlayLayout) and exploring a site (SiteExploreView)
 * fill the slots, which is what lets the one screen turn from one into the other without the frame moving.
 *
 * With no props it is the three columns of a wide screen (the right one resizable). The fight narrows it: `showLeft`
 * drops the left column, and `cardMode` says where the card goes: `column` (beside the map), `slip` (over the map's
 * right edge, for a portrait tablet) or `full` (a sheet over the window, for a phone), shown only while `cardOpen`.
 * The `foot` slot sits under everything (the phone's turn bar).
 */
const { showLeft = true, cardOpen = true, cardMode = "column" } = defineProps<{
  leftLabel: string;
  rightLabel: string;
  showLeft?: boolean;
  cardOpen?: boolean;
  cardMode?: "column" | "slip" | "full";
}>();

const { detailWidth, startMouse, startTouch } = useDetailResize(320);

// The Play screen is the whole window: the app's sidebar and top bar give way (as for Edit map), and the bar's
// back link is the way out. This holds at every width, a phone and a fight with no map included.
const appUi = useAppUiStore();
onMounted(() => {
  appUi.editorFocus = true;
});
onBeforeUnmount(() => {
  appUi.editorFocus = false;
});
</script>
