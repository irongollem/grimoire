/**
 * The phone's details sheet (#1460, design 13, frames 17 and 18): its stop (kept in the UI store), a drag that
 * follows the finger and settles on the nearest stop, and the keys and tap that move it without one.
 */
import { computed, ref } from "vue";
import {
  clampSheetPx,
  cycleHeight,
  nearestHeight,
  sheetPx,
  stepHeight,
  TAP_SLOP_PX,
} from "@/lib/locations/atlasSheet";
import { useLocationsUiStore } from "@/stores/ui/locations";

/** A pause this long before the finger lifts means it was resting, not flicking. */
const STALE_FLICK_MS = 100;

/** The slice of a pointer event the drag reads, so a test can hand it plain numbers. */
export interface SheetPointer {
  clientY: number;
  pointerId: number;
  timeStamp: number;
  button?: number;
}

export function useAtlasSheet(options: { /** Space between the app's bars, px; 0 until measured. */ available: () => number }) {
  const ui = useLocationsUiStore();
  const dragPx = ref<number | null>(null);
  const height = computed(() => ui.atlasSheetHeight);
  /** Where the sheet stands when nobody holds it. */
  const settledPx = computed(() => sheetPx(height.value, options.available()));
  /** Where it is drawn: under the finger while one drags it. */
  const px = computed(() => dragPx.value ?? settledPx.value);

  let drag: { startY: number; startPx: number; lastY: number; lastT: number; velocity: number; moved: boolean } | null = null;

  function onPointerDown(e: SheetPointer): void {
    if (e.button !== undefined && e.button !== 0) return;
    drag = { startY: e.clientY, startPx: settledPx.value, lastY: e.clientY, lastT: e.timeStamp, velocity: 0, moved: false };
  }

  function onPointerMove(e: SheetPointer): void {
    if (!drag) return;
    const grown = drag.startY - e.clientY;
    if (!drag.moved && Math.abs(grown) < TAP_SLOP_PX) return;
    drag.moved = true;
    const dt = e.timeStamp - drag.lastT;
    if (dt > 0) drag.velocity = (drag.lastY - e.clientY) / dt;
    drag.lastY = e.clientY;
    drag.lastT = e.timeStamp;
    dragPx.value = clampSheetPx(drag.startPx + grown, options.available());
  }

  function onPointerUp(e: SheetPointer): void {
    if (!drag) return;
    const { moved, velocity, lastT } = drag;
    const releasedAt = dragPx.value ?? drag.startPx;
    drag = null;
    dragPx.value = null;
    if (!moved) {
      ui.atlasSheetHeight = cycleHeight(height.value);
      return;
    }
    ui.atlasSheetHeight = nearestHeight(releasedAt, e.timeStamp - lastT > STALE_FLICK_MS ? 0 : velocity, options.available());
  }

  /** The pointer was taken from the handle (a scroll or a system gesture): the sheet goes back where it was. */
  function onPointerCancel(): void {
    drag = null;
    dragPx.value = null;
  }

  /** Arrows step a stop, Enter and Space do what a tap does. Returns whether the key was the sheet's. */
  function onKeydown(key: string): boolean {
    if (key === "ArrowUp") ui.atlasSheetHeight = stepHeight(height.value, 1);
    else if (key === "ArrowDown") ui.atlasSheetHeight = stepHeight(height.value, -1);
    else if (key === "Enter" || key === " ") ui.atlasSheetHeight = cycleHeight(height.value);
    else return false;
    return true;
  }

  /** Open the sheet to its tallest stop, as when something below the fold took focus. */
  function raise(): void {
    ui.atlasSheetHeight = "raised";
  }

  return {
    raise,
    height,
    px,
    settledPx,
    dragging: computed(() => dragPx.value !== null),
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onKeydown,
  };
}
