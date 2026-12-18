<template>
  <svg
    ref="svg"
    class="absolute select-none"
    data-testid="brush-layer"
    :style="{
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      pointerEvents: painting ? 'auto' : 'none',
      touchAction: painting ? 'none' : 'auto',
      cursor: painting ? 'crosshair' : 'auto',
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
    <g v-for="shape in shapes" :key="shape.key" :class="shape.colour" :data-kind="shape.kind" fill="none" stroke="currentColor">
      <template v-if="shape.band">
        <circle
          v-if="shape.points.length === 1"
          :cx="shape.points[0][0]"
          :cy="shape.points[0][1]"
          :r="shape.radius"
          fill="currentColor"
          stroke="none"
          :opacity="shape.selected ? 0.6 : 0.35"
        />
        <polyline
          v-else
          :points="pointList(shape.points)"
          :stroke-width="2 * shape.radius"
          stroke-linecap="round"
          stroke-linejoin="round"
          :opacity="shape.selected ? 0.6 : 0.35"
        />
      </template>
      <polyline
        v-if="!shape.band || shape.selected"
        :points="pointList(shape.points)"
        stroke-width="2"
        stroke-linejoin="round"
        :stroke-dasharray="shape.selected ? '6 4' : undefined"
        vector-effect="non-scaling-stroke"
      />
      <template v-if="shape.cliff">
        <path :d="shape.cliff.ticks" stroke-width="1.5" vector-effect="non-scaling-stroke" />
        <path :d="shape.cliff.arrow" fill="currentColor" stroke="none" />
      </template>
    </g>
  </svg>
</template>

<script setup lang="ts">
/**
 * The brush's glass pane over the rolled map (#1456): turns pointer events into metres for `useMapBrush` and
 * draws the strokes and the one being painted. It draws nothing and takes no pointer while the brush is away, so
 * the page scrolls under a finger as before.
 */
import { computed, shallowRef, useTemplateRef, watch } from "vue";
import { useResizeObserver } from "@vueuse/core";
import type { MapBrush } from "@/mapwright/composables/useMapBrush";
import { metresAt, sheetViewBox } from "@/mapwright/lib/brush/sheetPoint";
import { arcLengths } from "@/mapwright/lib/polyline";
import { CLIFF_FACE } from "@/mapwright/lib/strokes";
import type { Point, Stroke, TownStrokeKind, View } from "@/mapwright/public/types";

const {
  brush,
  canvas,
  view,
  strokes,
  disabled = false,
} = defineProps<{
  brush: MapBrush;
  /** The picture being painted on; the pane lies exactly over it. */
  canvas: HTMLCanvasElement | null;
  view: View;
  strokes: readonly Stroke<TownStrokeKind>[];
  disabled?: boolean;
}>();

const painting = computed(() => brush.on.value && !disabled);

// The canvas sits centred in its parent, so both can move it.
const box = shallowRef({ left: 0, top: 0, width: 0, height: 0 });
function measure() {
  if (!canvas) return;
  box.value = { left: canvas.offsetLeft, top: canvas.offsetTop, width: canvas.offsetWidth, height: canvas.offsetHeight };
}
useResizeObserver(() => [canvas, canvas?.parentElement], measure);
watch(() => [canvas, view], measure, { immediate: true, flush: "post" });

const svg = useTemplateRef<SVGSVGElement>("svg");
/** The one pointer that is painting. A second finger is not listened to. */
let pointer: number | null = null;

function at(event: PointerEvent): { point: Point; scale: number } | null {
  const rect = canvas?.getBoundingClientRect();
  if (!rect || !rect.width) return null;
  return { point: metresAt(view, rect, event.clientX, event.clientY), scale: rect.width / view.width };
}

function down(event: PointerEvent) {
  if (!painting.value || event.button !== 0 || brush.draft.value) return;
  const hit = at(event);
  if (!hit) return;
  event.preventDefault();
  pointer = event.pointerId;
  svg.value?.setPointerCapture?.(event.pointerId);
  // A finger wobbles more than a mouse before it means to drag.
  const slop = event.pointerType === "touch" ? 10 : 4;
  brush.begin(hit.point, { tapSlopMetres: slop / hit.scale });
}

function move(event: PointerEvent) {
  if (event.pointerId !== pointer) return;
  const hit = at(event);
  if (hit) brush.to(hit.point);
}

function up(event: PointerEvent) {
  if (event.pointerId !== pointer) return;
  pointer = null;
  brush.end();
}

/** The browser took the pointer away (a system gesture): the half-drawn stroke is not kept. */
function abort(event: PointerEvent) {
  if (event.pointerId !== pointer) return;
  pointer = null;
  brush.cancel();
}

watch(
  () => disabled,
  (now) => now && brush.cancel(),
);

const COLOURS: Record<TownStrokeKind, string> = {
  water: "text-sky-700",
  river: "text-blue-800",
  high: "text-amber-800",
  cliff: "text-stone-900",
  forest: "text-green-800",
  clear: "text-rose-700",
};

const pointList = (points: readonly Point[]) => points.map(([x, y]) => `${x},${y}`).join(" ");

/** Metres: a tick is shorter than the face it stands for, so the marks read over the map without covering it. */
const TICK = CLIFF_FACE * 0.6;

/** Hachures on the low side, which is the right of travel (y runs south), and a head showing the way drawn. */
function cliffMarks(points: readonly Point[]): { ticks: string; arrow: string } {
  const lengths = arcLengths(points);
  let ticks = "";
  let arrow = "";
  let next = CLIFF_FACE;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const length = lengths[i] - lengths[i - 1];
    if (!length) continue;
    const ux = (bx - ax) / length;
    const uy = (by - ay) / length;
    for (; next <= lengths[i]; next += 2 * CLIFF_FACE) {
      const x = ax + ux * (next - lengths[i - 1]);
      const y = ay + uy * (next - lengths[i - 1]);
      ticks += `M${x} ${y}L${x - uy * TICK} ${y + ux * TICK}`;
    }
    // Overwritten by each later segment, so the head ends up on the last one.
    const size = CLIFF_FACE * 0.6;
    const [tx, ty] = [bx - ux * size, by - uy * size];
    arrow = `M${bx} ${by}L${tx - (uy * size) / 2} ${ty + (ux * size) / 2}L${tx + (uy * size) / 2} ${ty - (ux * size) / 2}Z`;
  }
  return { ticks, arrow };
}

function shape(key: string, kind: TownStrokeKind, radius: number, points: readonly Point[], selected: boolean) {
  return {
    key,
    kind,
    radius,
    points,
    selected,
    colour: COLOURS[kind],
    // A cliff's radius is how far the high ground runs back, not a width to shade.
    band: kind !== "cliff",
    cliff: kind === "cliff" ? cliffMarks(points) : null,
  };
}

const shapes = computed(() => {
  if (!brush.on.value) return [];
  const painted = strokes.flatMap((stroke) =>
    stroke.paths.map((path, i) =>
      shape(`${stroke.id}:${i}`, stroke.kind, stroke.radius, path, stroke.id === brush.selectedId.value),
    ),
  );
  const draft = brush.draft.value;
  if (!draft) return painted;
  return [...painted, shape("draft", draft.kind, draft.radius, draft.fitted ?? draft.raw, false)];
});
</script>
