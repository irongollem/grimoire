<template>
  <!--
    The phone's details sheet (#1460, design 13, frames 17 and 18): a slip whose top edge is on screen, over the map,
    with a grab handle. Three heights (handle only, rest, raised); only raised scrolls its body, so at rest the page
    simply stops at the sheet's bottom edge.
  -->
  <section
    data-slip
    class="absolute right-[-0.5rem] bottom-[-0.75rem] left-[-0.5rem] z-20 flex flex-col overflow-hidden bg-card"
    :class="sheet.dragging.value ? '' : 'transition-[height] duration-200 ease-out motion-reduce:transition-none'"
    :style="{ height: `calc(${sheet.px.value}px + 0.75rem)` }"
    aria-label="Details"
  >
    <!-- A slider by role: arrows step the stops, Enter and Space do what a tap does. -->
    <div
      role="slider"
      tabindex="0"
      class="group flex h-9 w-full shrink-0 touch-none items-start justify-center pt-2 select-none focus-visible:outline-none"
      aria-label="Details sheet height"
      aria-orientation="vertical"
      :aria-valuemin="0"
      :aria-valuemax="SHEET_HEIGHTS.length - 1"
      :aria-valuenow="SHEET_HEIGHTS.indexOf(sheet.height.value)"
      :aria-valuetext="VALUE_TEXT[sheet.height.value]"
      data-testid="atlas-sheet-handle"
      @pointerdown="down"
      @pointermove="sheet.onPointerMove"
      @pointerup="sheet.onPointerUp"
      @pointercancel="sheet.onPointerCancel"
      @keydown="key"
    >
      <span class="mt-0.5 h-1.5 w-11 rounded-full bg-border group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-ring" aria-hidden="true" />
    </div>

    <!-- The body is clipped below its stop; at raised it is a page that scrolls inside the sheet. -->
    <div
      ref="body"
      class="min-h-0 flex-1 px-4 pb-6"
      :class="sheet.height.value === 'raised' ? 'overflow-y-auto overscroll-contain' : 'overflow-clip'"
      :inert="sheet.height.value === 'handle'"
      @focusin="onFocusin"
      @scroll="onScroll"
    >
      <slot />
    </div>
  </section>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { useAtlasSheet } from "@/composables/locations/useAtlasSheet";
import { SHEET_HEIGHTS, type SheetHeight } from "@/lib/locations/atlasSheet";

const { available } = defineProps<{
  /** The space between the app's bars, px: the sheet's heights are fractions of it. */
  available: number;
}>();

const VALUE_TEXT: Record<SheetHeight, string> = { handle: "Handle only", rest: "Half open", raised: "Raised" };

const sheet = useAtlasSheet({ available: () => available });

const body = ref<HTMLElement | null>(null);

/**
 * Below the fold of a clipped body nobody can scroll to it (a phone has no way to scroll a box that is not
 * scrollable), so the sheet rises to show what took focus instead.
 */
function onFocusin(e: FocusEvent): void {
  const el = body.value;
  const target = e.target;
  if (!el || !(target instanceof HTMLElement) || sheet.height.value === "raised") return;
  const room = el.getBoundingClientRect();
  const seen = target.getBoundingClientRect();
  if (seen.bottom <= room.bottom + 1 && seen.top >= room.top - 1) return;
  sheet.raise();
  void nextTick(() => target.scrollIntoView?.({ block: "nearest" }));
}

/** A body that scrolled at rest anyway (a programmatic scrollIntoView): put it back and rise instead. */
function onScroll(): void {
  const el = body.value;
  if (!el || sheet.height.value === "raised" || el.scrollTop === 0) return;
  el.scrollTop = 0;
  sheet.raise();
}

/** Coming back from raised, the body shows from its top again. */
watch(
  () => sheet.height.value,
  (h) => {
    if (h !== "raised" && body.value) body.value.scrollTop = 0;
  },
  { flush: "post" },
);

function down(e: PointerEvent): void {
  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  sheet.onPointerDown(e);
}

function key(e: KeyboardEvent): void {
  if (sheet.onKeydown(e.key)) e.preventDefault();
}
</script>
