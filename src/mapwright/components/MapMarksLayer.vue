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
        v-for="(ring, index) in outline"
        :key="index"
        data-testid="tapped"
        :points="pointList(ring)"
        fill="currentColor"
        fill-opacity="0.2"
        stroke="currentColor"
        stroke-width="3"
        stroke-linejoin="round"
        vector-effect="non-scaling-stroke"
      />
      <polygon
        v-for="lock in lockList"
        :key="lock.id"
        :points="pointList(lock.ring)"
        :data-lock="lock.id"
        fill="currentColor"
        :fill-opacity="lock.id === locks?.selectedId.value && locks?.on.value ? 0.28 : locks?.on.value ? 0.14 : 0.04"
        stroke="currentColor"
        :stroke-width="lock.id === locks?.selectedId.value && locks?.on.value ? 3 : 1.5"
        stroke-dasharray="6 4"
        stroke-linejoin="round"
        vector-effect="non-scaling-stroke"
      />
      <template v-if="locks?.on.value">
        <g v-for="hold in held" :key="hold.id" :data-held="hold.id">
          <polyline
            v-for="(line, index) in hold.lines"
            :key="index"
            :points="pointList(line)"
            fill="none"
            stroke="currentColor"
            stroke-width="4"
            stroke-linecap="round"
            stroke-linejoin="round"
            vector-effect="non-scaling-stroke"
          />
        </g>
      </template>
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
    <!-- Names first, then every dot over them: a dot is what the finger aims at. The pill is the Atlas pin's. -->
    <g v-for="pin in marks" :key="pin.id" :data-label="pin.id">
      <line
        v-if="pin.label.led"
        :x1="pin.at[0]"
        :y1="pin.at[1]"
        :x2="pin.label.x + pin.label.width / 2"
        :y2="pin.label.y + pin.label.height / 2"
        class="stroke-stone-900/60"
        vector-effect="non-scaling-stroke"
      />
      <rect
        :x="pin.label.x"
        :y="pin.label.y"
        :width="pin.label.width"
        :height="pin.label.height"
        :rx="pin.label.height / 2"
        class="fill-card/95 stroke-border"
        vector-effect="non-scaling-stroke"
      />
      <text
        :x="pin.label.x + pin.label.width / 2"
        :y="pin.label.y + pin.label.height / 2"
        :font-size="size"
        text-anchor="middle"
        dominant-baseline="central"
        class="fill-foreground font-semibold"
      >
        {{ pin.name }}
      </text>
    </g>
    <circle
      v-for="pin in marks"
      :key="pin.id"
      :data-pin="pin.id"
      :cx="pin.at[0]"
      :cy="pin.at[1]"
      :r="unit * pin.px"
      class="fill-primary stroke-white"
      stroke-width="2"
      vector-effect="non-scaling-stroke"
    />
    <!-- The places the land grew: a hollow ring, where a child's pin is a filled dot. Only the Places tool shows them. -->
    <circle
      v-for="mark in grown"
      :key="mark.id"
      :data-invented="mark.id"
      :cx="mark.at[0]"
      :cy="mark.at[1]"
      :r="unit * mark.px"
      fill="none"
      class="stroke-primary"
      :stroke-width="mark.chosen ? 4 : 2.5"
      vector-effect="non-scaling-stroke"
    />
  </svg>
</template>

<script setup lang="ts">
/**
 * The DM's locks and child-place pins over the rolled map (#1456), on their own glass pane. They are drawn here
 * only: the kept picture carries neither, and the Atlas lays its own pins over it. The pane takes the pointer
 * while the lock or places tool is out.
 */
import { computed, useTemplateRef, watch } from "vue";
import type { MapLocks, RingLock } from "@/mapwright/composables/useMapLocks";
import type { PlacePins } from "@/mapwright/composables/usePlacePins";
import { useSheetPointer } from "@/mapwright/composables/useSheetPointer";
import { sheetViewBox } from "@/mapwright/lib/brush/sheetPoint";
import { labelSize, layoutPinLabels } from "@/mapwright/lib/place/pinLabels";
import { PIN_RADIUS } from "@/mapwright/lib/place/pins";
import type { Point, View } from "@/mapwright/public/types";

const {
  locks,
  pins,
  lockList = [],
  held = [],
  canvas,
  view,
  disabled = false,
  outline = [],
} = defineProps<{
  /** A map with no locks leaves both out. */
  locks?: MapLocks;
  pins: PlacePins;
  lockList?: readonly RingLock[];
  /** A land's held stretches of border, shown while the Lock is in hand: the whole of what each ring holds. */
  held?: readonly { id: string; lines: Point[][] }[];
  canvas: HTMLCanvasElement | null;
  view: View;
  disabled?: boolean;
  /** The outlines of what the DM tapped to make a place of. */
  outline?: readonly Point[][];
}>();

const tool = computed(() => {
  if (disabled) return null;
  return locks?.on.value ? locks : pins.on.value ? pins : null;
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
    locks?.cancel();
    pins.cancel();
  },
);

/** Metres in one CSS pixel, so a pin and its name read the same on any sheet. */
const unit = computed(() => (box.value.width ? view.width / box.value.width : 1));
const size = computed(() => labelSize(view, unit.value));
/** The pins with their names laid out; the chosen one's name gets the best spot. */
const marks = computed(() => {
  const chosen = pins.on.value ? pins.chosen.value : null;
  const dots = [...pins.shown.value]
    .sort((a, b) => Number(b.placeId === chosen) - Number(a.placeId === chosen))
    .map((pin) => {
      const px = pin.placeId === chosen ? PIN_RADIUS.chosen : PIN_RADIUS.plain;
      return { id: pin.placeId, name: pin.name, at: pin.at, px, radius: (px + PIN_RADIUS.outline) * unit.value };
    });
  const labels = layoutPinLabels(dots, size.value, view);
  return dots.map((dot) => ({ ...dot, label: labels.get(dot.id)! }));
});
/** The invented places as rings, the chosen one the larger. */
const grown = computed(() => {
  if (!pins.on.value) return [];
  return pins.invented.value.map((mark) => {
    const chosen = mark.id === pins.chosen.value;
    return { id: mark.id, at: mark.at, chosen, px: chosen ? PIN_RADIUS.chosen : PIN_RADIUS.plain };
  });
});
const draft = computed(() => {
  const drawn = locks?.draft.value;
  return drawn ? (drawn.fitted ? [...drawn.fitted, drawn.fitted[0]] : drawn.raw) : null;
});
const pointList = (points: readonly Point[]) => points.map(([x, y]) => `${x},${y}`).join(" ");
</script>
