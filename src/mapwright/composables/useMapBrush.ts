/*
 * The Roll a map screen's brush (#1456): the Cartographer's gestures (New shape / Extend selected, a moving
 * footprint, fit on pause) over a town or a land recipe's painted strokes (its `palette` says which). It owns the pointer-level rules; the component turns
 * pointer events into metres (`lib/brush/sheetPoint.ts`) and draws what this returns. Nothing is stored here:
 * an edit goes out through `commit`, and undo is a history of this session only.
 */
import { computed, getCurrentScope, onScopeDispose, ref, shallowRef } from "vue";
import { BRUSH_FIT_PAUSE_MS } from "@/lib/map/gestures/brushPath";
import { brushKind, type BrushPalette } from "@/mapwright/lib/brush/palettes";
import {
  addStroke,
  extendStroke,
  fitPath,
  removeStroke,
  strokeAt,
} from "@/mapwright/lib/brush/strokeEdit";
import type { Point, Stroke, PaintKind } from "@/mapwright/public/types";
import type { BrushRegionMode } from "@/types/dungeonMap.types";

/** The stroke under the pointer, not yet part of the recipe. */
export interface BrushDraft<K extends PaintKind> {
  /** Every point the pointer has been at, metres: the moving footprint. */
  raw: Point[];
  /** What would be painted, once the pointer has rested; null while it moves, and for a line still too short. */
  fitted: Point[] | null;
  kind: K;
  radius: number;
  /** It will be added to the selected stroke. */
  extending: boolean;
}

/** Why the last gesture painted nothing: a line (river, cliff) too short to keep, or a limit of the recipe. */
export type BrushRefusal = "tooShort" | "full";

export interface MapBrushInputs<K extends PaintKind> {
  /** What can be painted: `TOWN_BRUSH` or `LAND_BRUSH`. */
  palette: BrushPalette<K>;
  strokes: () => readonly Stroke<K>[];
  /** Takes the whole next list; `strokes` must answer with it straight away. */
  commit: (next: Stroke<K>[]) => void;
  newId: () => string;
}

export function useMapBrush<K extends PaintKind>(inputs: MapBrushInputs<K>) {
  const { palette } = inputs;
  const active = ref(false);
  const chosenKind = shallowRef<K>(palette.start);
  const chosenMode = ref<BrushRegionMode>("new");
  /** Each kind keeps its own size. */
  const sizes = shallowRef(
    Object.fromEntries(palette.kinds.map(({ value, size }) => [value, size.start])) as Record<K, number>,
  );
  const picked = ref<string | null>(null);
  const draft = shallowRef<BrushDraft<K> | null>(null);
  const history = shallowRef<Stroke<K>[][]>([]);
  const refused = ref<BrushRefusal | null>(null);

  const selected = computed(() => inputs.strokes().find((stroke) => stroke.id === picked.value) ?? null);
  const selectedId = computed(() => selected.value?.id ?? null);
  const extending = computed(() => chosenMode.value === "extend" && selected.value !== null);

  // With nothing selected there is nothing to extend, whatever was chosen before.
  const mode = computed<BrushRegionMode>({
    get: () => (extending.value ? "extend" : "new"),
    set: (next) => {
      chosenMode.value = next;
    },
  });
  /** While extending, the selected stroke's kind and radius; setting either then does nothing. */
  const kind = computed<K>({
    get: () => (extending.value ? selected.value!.kind : chosenKind.value),
    set: (next) => {
      if (!extending.value) chosenKind.value = next;
    },
  });
  const radius = computed<number>({
    get: () => (extending.value ? selected.value!.radius : sizes.value[chosenKind.value]),
    set: (next) => {
      if (extending.value) return;
      const { min, max } = brushKind(palette, chosenKind.value).size;
      sizes.value = { ...sizes.value, [chosenKind.value]: Math.max(min, Math.min(max, next)) };
    },
  });

  // The gesture's own facts, fixed at the press like the Cartographer's brush.
  let target: string | null = null;
  let slop = 0;
  let dragged = false;
  let pause: ReturnType<typeof setTimeout> | undefined;

  /** Drops the stroke in flight; nothing is painted. */
  function cancel(): void {
    clearTimeout(pause);
    draft.value = null;
  }

  const on = computed<boolean>({
    get: () => active.value,
    set: (next) => {
      active.value = next;
      if (!next) cancel();
    },
  });

  function begin(point: Point, options: { tapSlopMetres: number }): void {
    // A second finger must not restart the stroke the first one is drawing.
    if (!active.value || draft.value) return;
    refused.value = null;
    target = extending.value ? selectedId.value : null;
    slop = options.tapSlopMetres;
    dragged = false;
    draft.value = { raw: [point], fitted: null, kind: kind.value, radius: radius.value, extending: target !== null };
  }

  function to(point: Point): void {
    const current = draft.value;
    if (!current) return;
    const [x, y] = current.raw[0];
    // Once past the slop it stays a drag, even if the pointer comes back to where it started.
    const dx = point[0] - x;
    const dy = point[1] - y;
    if (Math.sqrt(dx * dx + dy * dy) >= slop) dragged = true;
    const next: BrushDraft<K> = { ...current, raw: [...current.raw, point], fitted: null };
    draft.value = next;
    clearTimeout(pause);
    pause = setTimeout(() => {
      draft.value = { ...next, fitted: fitPath(palette, next.raw, next.kind, next.radius) };
    }, BRUSH_FIT_PAUSE_MS);
  }

  function apply(next: Stroke<K>[]): void {
    history.value = [...history.value, [...inputs.strokes()]];
    inputs.commit(next);
  }

  /** Paints the path, as a new stroke or onto the one being extended. The new stroke's id, or null if refused. */
  function paint(stroke: BrushDraft<K>, path: Point[]): string | null {
    const id = target ?? inputs.newId();
    const next = target
      ? extendStroke(inputs.strokes(), target, path)
      : addStroke(inputs.strokes(), { id, kind: stroke.kind, radius: stroke.radius, path });
    if (!next) {
      refused.value = "full";
      return null;
    }
    apply(next);
    return id;
  }

  /** A tap picks the stroke under it. On bare ground it lets go, and dabs if the kind covers an area. */
  function tap(stroke: BrushDraft<K>): void {
    const [x, y] = stroke.raw[0];
    const hit = strokeAt(palette, inputs.strokes(), x, y, slop);
    // A line kind has no dab: fitPath answers null for one point.
    const dab = fitPath(palette, [stroke.raw[0]], stroke.kind, stroke.radius);
    // Extending, a tap on the shape being extended is paint: it is how a lake is dabbed larger.
    if (hit && !(dab && hit.id === target)) {
      picked.value = hit.id;
      return;
    }
    if (dab) paint(stroke, dab);
    // A dab onto the stroke being extended keeps it selected, or the next one would start a new shape.
    if (!dab || !target) picked.value = null;
  }

  function end(): void {
    const stroke = draft.value;
    if (!stroke) return;
    cancel();
    if (!dragged) {
      tap(stroke);
      return;
    }
    const path = fitPath(palette, stroke.raw, stroke.kind, stroke.radius);
    if (!path) {
      refused.value = "tooShort";
      return;
    }
    const id = paint(stroke, path);
    if (id) picked.value = id;
  }

  function undo(): void {
    const previous = history.value[history.value.length - 1];
    if (!previous) return;
    cancel();
    refused.value = null;
    history.value = history.value.slice(0, -1);
    inputs.commit(previous);
  }

  /** Deletes the selected stroke. */
  function remove(): void {
    const id = selectedId.value;
    if (!id) return;
    cancel();
    refused.value = null;
    apply(removeStroke(inputs.strokes(), id));
    picked.value = null;
  }

  /** One step bigger or smaller. */
  function resize(direction: 1 | -1): void {
    radius.value += direction * brushKind(palette, chosenKind.value).size.step;
  }

  /** Forgets the history and the selection: for when the recipe is loaded afresh. */
  function reset(): void {
    cancel();
    history.value = [];
    picked.value = null;
    refused.value = null;
  }

  if (getCurrentScope()) onScopeDispose(cancel);

  return {
    palette,
    /** Whether the brush is out. Turning it off drops a stroke in flight. */
    on,
    kind,
    mode,
    radius,
    selectedId,
    draft,
    refused,
    canUndo: computed(() => history.value.length > 0),
    begin,
    to,
    end,
    cancel,
    undo,
    remove,
    resize,
    reset,
    dispose: cancel,
  };
}

export type MapBrush<K extends PaintKind> = ReturnType<typeof useMapBrush<K>>;
