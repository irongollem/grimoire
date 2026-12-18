<template>
  <svg
    ref="svg"
    class="absolute select-none"
    data-testid="marks-layer"
    :style="{
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      pointerEvents: tool ? 'auto' : 'none',
      touchAction: tool ? 'none' : 'auto',
      cursor: tool ? 'crosshair' : 'auto',
    }"
    :viewBox="sheetViewBox(view)"
    preserveAspectRatio="none"
    aria-hidden="true"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="abort"
    @lostpointercapture="abort"
    @contextmenu.prevent
  >
    <g class="text-violet-800">
      <polygon
        v-for="lock in lockList"
        :key="lock.id"
        :points="pointList(lock.ring)"
        :data-lock="lock.id"
        fill="currentColor"
        :fill-opacity="lock.id === locks.selectedId.value && locks.on.value ? 0.28 : locks.on.value ? 0.14 : 0.04"
        stroke="currentColor"
        :stroke-width="lock.id === locks.selectedId.value && locks.on.value ? 3 : 1.5"
        stroke-dasharray="6 4"
        stroke-linejoin="round"
        vector-effect="non-scaling-stroke"
      />
      <polyline
        v-if="draft"
        data-testid="lock-draft"
        :points="pointList(draft)"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linejoin="round"
        vector-effect="non-scaling-stroke"
      />
    </g>
    <g v-for="pin in pins.shown.value" :key="pin.placeId" :data-pin="pin.placeId">
      <circle
        :cx="pin.at[0]"
        :cy="pin.at[1]"
        :r="unit * (pin.placeId === pins.chosen.value && pins.on.value ? PIN_RADIUS.chosen : PIN_RADIUS.plain)"
        class="fill-primary stroke-white"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
      />
      <text
        :x="pin.at[0]"
        :y="pin.at[1] - unit * 12"
        :font-size="unit * 13"
        :stroke-width="unit * 3"
        text-anchor="middle"
        paint-order="stroke"
        class="fill-stone-900 stroke-white font-semibold"
      >
        {{ pin.name }}
      </text>
    </g>
  </svg>
</template>

<script setup lang="ts">
/**
 * The DM's locks and child-place pins over the rolled map (#1456), on their own glass pane. They are drawn here
 * only: the kept picture carries neither, and the Atlas lays its own pins over it. The pane takes the pointer
 * while the lock or places tool is out.
 */
import { computed, useTemplateRef, watch } from "vue";
import type { MapLocks } from "@/mapwright/composables/useMapLocks";
import type { PlacePins } from "@/mapwright/composables/usePlacePins";
import { useSheetPointer } from "@/mapwright/composables/useSheetPointer";
import { sheetViewBox } from "@/mapwright/lib/brush/sheetPoint";
import { PIN_RADIUS } from "@/mapwright/lib/place/pins";
import type { TownLock } from "@/mapwright/public/town";
import type { Point, View } from "@/mapwright/public/types";

const {
  locks,
  pins,
  lockList,
  canvas,
  view,
  disabled = false,
} = defineProps<{
  locks: MapLocks;
  pins: PlacePins;
  lockList: readonly TownLock[];
  canvas: HTMLCanvasElement | null;
  view: View;
  disabled?: boolean;
}>();

const tool = computed(() => {
  if (disabled) return null;
  return locks.on.value ? locks : pins.on.value ? pins : null;
});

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
    if (!now) return;
    locks.cancel();
    pins.cancel();
  },
);

/** Metres in one CSS pixel, so a pin and its name read the same on any sheet. */
const unit = computed(() => (box.value.width ? view.width / box.value.width : 1));
const draft = computed(() => {
  const drawn = locks.draft.value;
  return drawn ? (drawn.fitted ? [...drawn.fitted, drawn.fitted[0]] : drawn.raw) : null;
});
const pointList = (points: readonly Point[]) => points.map(([x, y]) => `${x},${y}`).join(" ");
</script>
