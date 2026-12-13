import { onBeforeUnmount, ref, computed } from "vue";
import { useStorage } from "@vueuse/core";
import { safeLocalStorage } from "@/lib/safeLocalStorage";

/** Where the DM's choice is remembered, per device. */
export const PLAY_LIST_HEIGHT_KEY = "grimoire:play-initiative-height";
/** The shortest the initiative list gets: a heading and a couple of rows. */
export const PLAY_LIST_MIN = 144;
/** The room the unplaced tray keeps below the divider, whatever the DM drags to. */
export const PLAY_TRAY_ROOM = 96;
/**
 * About eight rows of the well-sized row (a size-9 portrait in a 2.75rem box, a hairline apart) under the "Initiative"
 * heading, so a typical fight shows whole before the list scrolls.
 */
export const PLAY_LIST_DEFAULT = 448;
const KEY_STEP = 24;

/**
 * The Play screen's divider between the initiative list and the tray of combatants with no square on the map: the
 * list's height in pixels, remembered per device, kept inside [min, column height - tray room]. `columnHeight`
 * is the left column's own height, read each time so a taller window gives the list more room to be dragged into.
 */
export function usePlayListSplit(columnHeight: () => number) {
  const stored = useStorage(PLAY_LIST_HEIGHT_KEY, PLAY_LIST_DEFAULT, safeLocalStorage());
  const dragging = ref(false);

  const max = computed(() => {
    const room = columnHeight() - PLAY_TRAY_ROOM;
    // A column not measured yet (0) puts no ceiling on the stored height.
    return columnHeight() > 0 ? Math.max(PLAY_LIST_MIN, room) : Number.POSITIVE_INFINITY;
  });
  const clamp = (h: number) => Math.round(Math.min(max.value, Math.max(PLAY_LIST_MIN, h)));
  const height = computed(() => clamp(stored.value));

  let startY = 0;
  let startH = 0;
  function onMove(e: PointerEvent) {
    stored.value = clamp(startH + e.clientY - startY);
  }
  function stop() {
    dragging.value = false;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", stop);
    document.body.style.removeProperty("cursor");
    document.body.style.removeProperty("user-select");
  }
  function startDrag(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    dragging.value = true;
    startY = e.clientY;
    startH = height.value;
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", stop);
  }
  onBeforeUnmount(stop);

  return {
    height,
    min: PLAY_LIST_MIN,
    max,
    dragging,
    startDrag,
    /** Arrow keys: positive grows the list. */
    nudge: (direction: 1 | -1) => (stored.value = clamp(height.value + direction * KEY_STEP)),
    reset: () => (stored.value = PLAY_LIST_DEFAULT),
  };
}
