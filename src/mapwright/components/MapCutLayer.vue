<template>
  <svg
    ref="svg"
    class="absolute select-none"
    data-testid="cut-layer"
    :style="{
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      pointerEvents: tool ? 'auto' : 'none',
      touchAction: tool ? 'none' : 'auto',
      cursor: tool ? 'crosshair' : 'auto',
    }"
    :viewBox="viewBox"
    preserveAspectRatio="none"
    aria-hidden="true"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="abort"
    @lostpointercapture="abort"
    @contextmenu.prevent
  >
    <g v-if="shown" class="text-violet-800">
      <path v-if="grid" data-testid="cut-grid" :d="shown.grid" fill="none" stroke="currentColor" stroke-opacity="0.35" stroke-width="1" vector-effect="non-scaling-stroke" />
      <rect
        data-testid="cut-frame"
        :x="shown.x"
        :y="shown.y"
        :width="shown.side"
        :height="shown.side"
        fill="currentColor"
        :fill-opacity="grid ? 0 : 0.14"
        stroke="currentColor"
        stroke-width="3"
        stroke-linejoin="round"
        vector-effect="non-scaling-stroke"
      />
      <rect
        v-for="handle in shown.handles"
        :key="`${handle.sx},${handle.sy}`"
        data-testid="cut-handle"
        :x="handle.at[0] - (HANDLE_PX / 2) * unit"
        :y="handle.at[1] - (HANDLE_PX / 2) * unit"
        :width="HANDLE_PX * unit"
        :height="HANDLE_PX * unit"
        :rx="4 * unit"
        class="fill-white"
        fill-opacity="0.85"
        stroke="currentColor"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
      />
      <text
        data-testid="cut-size"
        :x="shown.x + shown.side / 2"
        :y="shown.labelY"
        :font-size="14 * unit"
        :stroke-width="4 * unit"
        text-anchor="middle"
        dominant-baseline="central"
        class="fill-current stroke-white font-semibold"
        paint-order="stroke"
      >
        {{ sideLabel(shown.squares, units) }}
      </text>
    </g>
  </svg>
</template>

<script setup lang="ts">
/**
 * The frame of a battle map cut over a canvas (#1456 story 17): on the rolled map, and again, with its 5 ft grid,
 * over the card's close-up. `useMapCut` holds the rules; this turns the pointer into them and draws the frame.
 */
import { computed, useTemplateRef, watch } from "vue";
import { cutHandles, HANDLE_PX, sideLabel, type MapCut } from "@/mapwright/composables/useMapCut";
import { useSheetPointer } from "@/mapwright/composables/useSheetPointer";
import { sheetViewBox } from "@/mapwright/lib/brush/sheetPoint";
import { frameOrigin, METRES_PER_SQUARE } from "@/mapwright/lib/cut/frame";
import type { ScreenUnits } from "@/mapwright/lib/place/units";
import type { View } from "@/mapwright/public/types";

const {
  cut,
  canvas,
  view,
  units,
  grid = false,
  disabled = false,
} = defineProps<{
  cut: MapCut;
  /** The canvas this lies over, showing `view`. */
  canvas: HTMLCanvasElement | null;
  view: View;
  units: ScreenUnits;
  grid?: boolean;
  disabled?: boolean;
}>();

const tool = computed(() => (!disabled && cut.on.value ? cut : null));

const svg = useTemplateRef<SVGSVGElement>("svg");
const { box, down, move, up, abort } = useSheetPointer({
  svg,
  canvas: () => canvas,
  view: () => view,
  tool: () => tool.value,
});

watch(
  () => disabled,
  (now) => {
    if (now) cut.cancel();
  },
);

/** The sheet's shape, unless the canvas has another (the close-up is square). */
const viewBox = computed(() => {
  const { width, height } = box.value;
  if (!width || !height) return sheetViewBox(view);
  const tall = (view.width * height) / width;
  return `${view.cx - view.width / 2} ${view.cy - tall / 2} ${view.width} ${tall}`;
});
/** Metres in one CSS pixel. */
const unit = computed(() => (box.value.width ? view.width / box.value.width : 1));

const shown = computed(() => {
  const frame = cut.frame.value;
  if (!cut.on.value || !frame) return null;
  const [x, y] = frameOrigin(frame);
  const side = frame.squares * METRES_PER_SQUARE;
  const lines = Array.from({ length: frame.squares - 1 }, (_, i) => (i + 1) * METRES_PER_SQUARE);
  const top = Number(viewBox.value.split(" ")[1]);
  return {
    x,
    y,
    side,
    squares: frame.squares,
    handles: cutHandles(frame, unit.value),
    grid: grid ? lines.map((at) => `M${x + at} ${y}v${side}M${x} ${y + at}h${side}`).join("") : "",
    // Above the frame, and kept on the canvas when the frame reaches its top.
    labelY: Math.max(y - 22 * unit.value, top + 10 * unit.value),
  };
});
</script>
