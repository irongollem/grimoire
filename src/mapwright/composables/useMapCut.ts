/*
 * The "cut a battle map" tool (#1456 story 17): the square the DM frames on a rolled town, in the recipe's metres.
 * A tap puts a square of the last size there, a drag on bare map draws one from the press, a drag inside the frame
 * moves it and a corner handle resizes it against the opposite corner. It is a `SheetGesture`, so the sheet and the
 * card's close-up both drive it through `useSheetPointer`. Nothing is stored here but the frame of this session.
 */
import { computed, ref, shallowRef } from "vue";
import { clampSquares, DEFAULT_SQUARES, FEET_PER_SQUARE, METRES_PER_SQUARE, type CutFrame } from "@/mapwright/lib/cut/frame";
import type { ScreenUnits } from "@/mapwright/lib/place/units";
import type { Point, View } from "@/mapwright/public/types";

/** A corner handle's target, in screen pixels. */
export const HANDLE_PX = 24;

/** The close-up shows this much more than the frame, so the handles have room. */
const CLOSEUP_MARGIN = 1.5;

export const closeUpView = ({ cx, cy, squares }: CutFrame): View => ({ cx, cy, width: squares * METRES_PER_SQUARE * CLOSEUP_MARGIN });

/** "120 ft", or "36 m" at the game's 1.5 m a square. */
export const sideLabel = (squares: number, units: ScreenUnits): string =>
  units === "metres" ? `${Math.round(squares * 1.5)} m` : `${squares * FEET_PER_SQUARE} ft`;

export interface CutHandle {
  /** Which way the corner lies from the centre. */
  sx: -1 | 1;
  sy: -1 | 1;
  /** Where its target is centred: on the corner, or just outside it when the frame is small on screen. */
  at: Point;
}

export function cutHandles({ cx, cy, squares }: CutFrame, metresPerPixel: number): CutHandle[] {
  const half = (squares * METRES_PER_SQUARE) / 2;
  // Under three targets across, handles on the corners would leave nothing to take hold of to move it.
  const out = (half * 2) / metresPerPixel < 3 * HANDLE_PX ? (HANDLE_PX / 2) * metresPerPixel : 0;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
  return corners.map(([sx, sy]) => ({ sx, sy, at: [cx + sx * (half + out), cy + sy * (half + out)] }));
}

type Gesture =
  | { kind: "draw"; start: Point }
  | { kind: "move"; start: Point; from: CutFrame }
  | { kind: "resize"; start: Point; from: CutFrame; handle: CutHandle };

export function useMapCut() {
  const active = ref(false);
  const frame = shallowRef<CutFrame | null>(null);
  /** The side a tap places: the last one framed. */
  const size = ref(DEFAULT_SQUARES);
  const dragging = ref(false);

  let gesture: Gesture | null = null;
  let before: { frame: CutFrame | null; size: number } = { frame: null, size: DEFAULT_SQUARES };
  let slop = 0;
  let dragged = false;

  function set(next: CutFrame): void {
    frame.value = next;
    size.value = next.squares;
  }

  /** Drops the gesture in flight and puts the frame back as it was. */
  function cancel(): void {
    if (!gesture) return;
    gesture = null;
    dragging.value = false;
    frame.value = before.frame;
    size.value = before.size;
  }

  const on = computed<boolean>({
    get: () => active.value,
    set: (next) => {
      active.value = next;
      if (!next) cancel();
    },
  });

  function begin(point: Point, options: { tapSlopMetres: number; metresPerPixel: number }): void {
    if (!active.value || gesture) return;
    before = { frame: frame.value, size: size.value };
    slop = options.tapSlopMetres;
    dragged = false;
    dragging.value = true;
    const now = frame.value;
    if (!now) {
      gesture = { kind: "draw", start: point };
      return;
    }
    const reach = (HANDLE_PX / 2) * options.metresPerPixel;
    const handle = cutHandles(now, options.metresPerPixel).find(
      (h) => Math.abs(point[0] - h.at[0]) <= reach && Math.abs(point[1] - h.at[1]) <= reach,
    );
    const half = (now.squares * METRES_PER_SQUARE) / 2;
    const inside = Math.abs(point[0] - now.cx) <= half && Math.abs(point[1] - now.cy) <= half;
    if (handle) gesture = { kind: "resize", start: point, from: now, handle };
    else gesture = inside ? { kind: "move", start: point, from: now } : { kind: "draw", start: point };
  }

  function to(point: Point): void {
    if (!gesture) return;
    const dx = point[0] - gesture.start[0];
    const dy = point[1] - gesture.start[1];
    // Once past the slop it stays a drag, even if the pointer comes back to where it started.
    if (Math.sqrt(dx * dx + dy * dy) >= slop) dragged = true;
    if (!dragged) return;
    if (gesture.kind === "move") {
      set({ ...gesture.from, cx: gesture.from.cx + dx, cy: gesture.from.cy + dy });
    } else if (gesture.kind === "resize") {
      const { from, handle } = gesture;
      const half = (from.squares * METRES_PER_SQUARE) / 2;
      // The opposite corner stays; the dragged one moves by as much as the pointer has.
      const squares = clampSquares(Math.max(half * 2 + handle.sx * dx, half * 2 + handle.sy * dy) / METRES_PER_SQUARE);
      const grown = (squares * METRES_PER_SQUARE) / 2 - half;
      set({ cx: from.cx + handle.sx * grown, cy: from.cy + handle.sy * grown, squares });
    } else {
      const squares = clampSquares(Math.max(Math.abs(dx), Math.abs(dy)) / METRES_PER_SQUARE);
      const half = (squares * METRES_PER_SQUARE) / 2;
      const [x, y] = gesture.start;
      set({ cx: x + (dx < 0 ? -half : half), cy: y + (dy < 0 ? -half : half), squares });
    }
  }

  function end(): void {
    const done = gesture;
    if (!done) return;
    gesture = null;
    dragging.value = false;
    // A tap on a handle only takes hold of it.
    if (!dragged && done.kind !== "resize") set({ cx: done.start[0], cy: done.start[1], squares: size.value });
  }

  /** The frame's side, keeping its centre; with no frame, the side the next tap places. */
  function setSquares(squares: number): void {
    const next = clampSquares(squares);
    if (frame.value) set({ ...frame.value, squares: next });
    else size.value = next;
  }

  function moveBy(across: number, down: number): void {
    const now = frame.value;
    if (now) set({ ...now, cx: now.cx + across * METRES_PER_SQUARE, cy: now.cy + down * METRES_PER_SQUARE });
  }

  /** Takes the frame off the map; the size is remembered. */
  function drop(): void {
    cancel();
    frame.value = null;
  }

  /** For when the recipe is loaded afresh. */
  function reset(): void {
    drop();
    size.value = DEFAULT_SQUARES;
  }

  return {
    on,
    frame,
    squares: computed(() => frame.value?.squares ?? size.value),
    dragging,
    begin,
    to,
    end,
    cancel,
    setSquares,
    moveBy,
    drop,
    reset,
  };
}

export type MapCut = ReturnType<typeof useMapCut>;
