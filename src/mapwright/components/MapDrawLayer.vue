<template>
  <svg
    ref="svg"
    class="absolute select-none"
    data-testid="draw-layer"
    :style="{
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      pointerEvents: drawing ? 'auto' : 'none',
      touchAction: drawing ? 'none' : 'auto',
      cursor: drawing ? 'crosshair' : 'auto',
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
    <g
      v-for="mark in marks"
      :key="mark.key"
      :data-drawn="mark.key"
      :data-type="mark.type"
      :data-stranded="mark.stranded || undefined"
      fill="none"
      :stroke-linecap="mark.type === 'bridge' ? 'butt' : 'round'"
      stroke-linejoin="round"
    >
      <path
        v-if="mark.selected"
        :d="mark.d"
        data-testid="draw-halo"
        class="stroke-violet-500/60"
        stroke-width="16"
        vector-effect="non-scaling-stroke"
      />
      <path
        v-for="(pass, i) in mark.passes"
        :key="i"
        :d="mark.d"
        :class="pass.class"
        :stroke-width="pass.width"
        :stroke-dasharray="pass.dash"
        vector-effect="non-scaling-stroke"
      />
      <text
        v-if="mark.label"
        :x="mark.label.at[0]"
        :y="mark.label.at[1]"
        :font-size="size"
        text-anchor="middle"
        dominant-baseline="central"
        class="fill-stone-900 stroke-amber-50 font-semibold uppercase tracking-widest"
        :stroke-width="size / 4"
        paint-order="stroke"
      >
        {{ mark.label.text }}
      </text>
    </g>
    <path
      v-if="draft"
      data-testid="draw-draft"
      :d="draft.d"
      fill="none"
      class="stroke-violet-800"
      stroke-width="2"
      stroke-dasharray="6 4"
      stroke-linejoin="round"
      vector-effect="non-scaling-stroke"
    />
    <circle
      v-for="(handle, i) in handles"
      :key="i"
      :data-handle="handle.role"
      :cx="handle.at[0]"
      :cy="handle.at[1]"
      :r="unit * (handle.role === 'start' ? 7 : 5)"
      class="fill-amber-50 stroke-violet-800"
      stroke-width="2"
      vector-effect="non-scaling-stroke"
    />
  </svg>
</template>

<script setup lang="ts">
/**
 * The hand-drawn roads, walls, bridges and districts over the rolled map (#1456), and their glass pane. While the
 * picture underneath does not carry them they are shown with the tool away too; once it does, only with the tool out,
 * so nothing is drawn twice. A bridge the water has left is always shown, marked.
 */
import { computed, useTemplateRef, watch } from "vue";
import type { MapDraw } from "@/mapwright/composables/useMapDraw";
import { useSheetPointer } from "@/mapwright/composables/useSheetPointer";
import { sheetViewBox } from "@/mapwright/lib/brush/sheetPoint";
import { isClosed, pointsOf, type DrawnFeature } from "@/mapwright/lib/draw/drawnEdit";
import { handLine } from "@/mapwright/lib/draw/handLine";
import { labelSize } from "@/mapwright/lib/place/pinLabels";
import type { Hand } from "@/mapwright/public/ink";
import type { Point, View } from "@/mapwright/public/types";

const {
  draw,
  canvas,
  view,
  hand,
  pictured = false,
  disabled = false,
} = defineProps<{
  draw: MapDraw;
  /** The picture being drawn on; the pane lies exactly over it. */
  canvas: HTMLCanvasElement | null;
  view: View;
  hand: Hand;
  /** The picture already shows what was drawn. */
  pictured?: boolean;
  disabled?: boolean;
}>();

const drawing = computed(() => draw.on.value && !disabled);

const svg = useTemplateRef<SVGSVGElement>("svg");
const { box, down, move, up, abort } = useSheetPointer({
  svg,
  canvas: () => canvas,
  view: () => view,
  tool: () => (drawing.value ? draw : null),
});

watch(
  () => disabled,
  (now) => now && draw.cancel(),
);

/** Metres in one CSS pixel. */
const unit = computed(() => (box.value.width ? view.width / box.value.width : 1));
const size = computed(() => labelSize(view, unit.value));

interface Pass {
  class: string;
  /** CSS pixels. */
  width: number;
  dash?: string;
}

const INK = "stroke-stone-900";
const PAPER = "stroke-amber-50";
/** An ink line with paper run down its middle reads as two edges. */
const cased = (width: number, middle: number, paper = PAPER): Pass[] => [
  { class: INK, width },
  { class: paper, width: middle },
];

const ROADS: Record<string, Pass[]> = {
  trail: [{ class: INK, width: 1.5, dash: "5 5" }],
  lane: cased(5, 2.5),
  street: cased(8, 5),
  avenue: cased(12, 8, "stroke-amber-100"),
};

const STRANDED: Pass[] = [
  { class: "stroke-destructive", width: 14, dash: "6 4" },
  { class: PAPER, width: 8 },
];

function passesOf(feature: DrawnFeature): Pass[] {
  switch (feature.type) {
    case "road":
      return ROADS[feature.class];
    case "wall":
      return feature.kind === "stone"
        ? cased(7, 2, "stroke-stone-400")
        : [
            { class: "stroke-amber-900", width: 2 },
            { class: "stroke-amber-900", width: 6, dash: "1.5 6" },
          ];
    case "bridge":
      return cased(14, 9, "stroke-stone-300");
    case "district":
      return [{ class: "stroke-rose-900", width: 2, dash: "10 5 2 5" }];
  }
}

/** The mean of the ring's corners: where its name stands. */
function middle(points: readonly Point[]): Point {
  const sum = points.reduce(([x, y], p) => [x + p[0], y + p[1]], [0, 0]);
  return [sum[0] / points.length, sum[1] / points.length];
}

const marks = computed(() => {
  const chosen = draw.on.value ? draw.selected.value : null;
  const lost = (f: DrawnFeature) => f.type === "bridge" && draw.stranded.value.has(f.id);
  return draw.shown.value.filter((f) => !pictured || draw.on.value || lost(f)).map((feature) => ({
    key: `${feature.type}:${feature.id}`,
    type: feature.type,
    d: handLine(pointsOf(feature), isClosed(feature), hand),
    stranded: lost(feature),
    passes: lost(feature) ? STRANDED : passesOf(feature),
    selected: chosen?.type === feature.type && chosen.id === feature.id,
    label: feature.type === "district" ? { text: feature.name, at: middle(feature.ring) } : null,
  }));
});

const draft = computed(() => {
  const line = draw.draft.value;
  return line ? { d: handLine(line.points, false, "surveyor") } : null;
});

/** The points that can be acted on: those put down, else the selected thing's. */
const handles = computed(() => {
  if (!draw.on.value) return [];
  const line = draw.draft.value;
  if (line) {
    // A long freehand drag is a line, not a row of dots.
    const shownPoints = line.points.length > 40 ? [line.points[0]] : line.points;
    return shownPoints.map((at, i) => ({ at, role: i === 0 && line.closed ? "start" : "point" }));
  }
  const chosen = draw.selected.value;
  if (!chosen) return [];
  const moved = draw.shown.value.find((f) => f.type === chosen.type && f.id === chosen.id) ?? chosen;
  return pointsOf(moved).map((at) => ({ at, role: "vertex" }));
});
</script>
