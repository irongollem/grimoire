/*
 * The Roll a map screen's places (#1456): the place's children, dropped on the map as pins. A tap with a child
 * chosen puts it there, a pin is dragged to move it, Remove takes it off and Undo goes back. The rules of what is
 * shown and kept are `lib/place/pins.ts`.
 */
import { computed, ref, shallowRef } from "vue";
import { PIN_RADIUS, placedAt, shownPins, withoutPlace, type ChildPlace, type ShownPin } from "@/mapwright/lib/place/pins";
import type { TownPinKind } from "@/mapwright/public/town";
import type { Pin, Point, View } from "@/mapwright/public/types";
import type { MapPin } from "@/types/location.types";

export interface PlacePinsInputs {
  recipePins: () => readonly Pin<TownPinKind>[];
  /** The pins the place held when the screen opened. */
  rowPins: () => readonly MapPin[];
  places: () => readonly ChildPlace[];
  storedView: () => View | null;
  /** The view on screen; null before the first picture. */
  view: () => View | null;
  commit: (next: Pin<TownPinKind>[]) => void;
  newId: () => string;
}

interface Step {
  pins: Pin<TownPinKind>[];
  removed: ReadonlySet<string>;
}

export function usePlacePins(inputs: PlacePinsInputs) {
  const active = ref(false);
  const chosen = ref<string | null>(null);
  /** Children whose Atlas pin the DM took off. */
  const removed = shallowRef<ReadonlySet<string>>(new Set());
  const history = shallowRef<Step[]>([]);
  /** The pin under the finger, drawn where it is being taken. */
  const drag = shallowRef<{ placeId: string; at: Point } | null>(null);

  const shown = computed<ShownPin[]>(() => {
    const view = inputs.view();
    if (!view) return [];
    const pins = shownPins({
      recipePins: inputs.recipePins(),
      rowPins: inputs.rowPins(),
      removed: removed.value,
      places: inputs.places(),
      storedView: inputs.storedView(),
      view,
    });
    const moving = drag.value;
    return moving ? pins.map((pin) => (pin.placeId === moving.placeId ? { ...pin, at: moving.at } : pin)) : pins;
  });

  let start: Point | null = null;
  let held: string | null = null;
  let slop = 0;
  let dragged = false;

  function cancel(): void {
    start = null;
    held = null;
    drag.value = null;
  }

  const on = computed<boolean>({
    get: () => active.value,
    set: (next) => {
      active.value = next;
      if (!next) cancel();
    },
  });

  const distance = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

  function begin(point: Point, options: { tapSlopMetres: number; metresPerPixel: number }): void {
    if (!active.value || start) return;
    start = point;
    slop = options.tapSlopMetres;
    dragged = false;
    // Only the mark itself: anything wider and a second place cannot be put down beside the first.
    const radius = (placeId: string) => (placeId === chosen.value ? PIN_RADIUS.chosen : PIN_RADIUS.plain) + PIN_RADIUS.outline;
    const near = shown.value
      .map((pin) => ({ pin, away: distance(pin.at, point) }))
      .filter((hit) => hit.away <= radius(hit.pin.placeId) * options.metresPerPixel)
      .sort((a, b) => a.away - b.away)[0];
    held = near?.pin.placeId ?? null;
    if (held) chosen.value = held;
  }

  function to(point: Point): void {
    if (!start) return;
    if (distance(point, start) >= slop) dragged = true;
    if (dragged && held) drag.value = { placeId: held, at: point };
  }

  const step = (): Step => ({ pins: [...inputs.recipePins()], removed: removed.value });

  function put(placeId: string, at: Point): void {
    history.value = [...history.value, step()];
    removed.value = new Set([...removed.value].filter((id) => id !== placeId));
    inputs.commit(placedAt(inputs.recipePins(), placeId, at, inputs.newId()));
  }

  function end(): void {
    if (!start) return;
    const from = start;
    const pin = held;
    const moved = drag.value;
    cancel();
    if (moved) put(moved.placeId, moved.at);
    else if (!pin && !dragged && chosen.value) put(chosen.value, from);
  }

  function remove(): void {
    const id = chosen.value;
    if (!id || !shown.value.some((pin) => pin.placeId === id)) return;
    cancel();
    history.value = [...history.value, step()];
    if (inputs.rowPins().some((pin) => pin.child_location_id === id)) removed.value = new Set([...removed.value, id]);
    inputs.commit(withoutPlace(inputs.recipePins(), id));
  }

  function undo(): void {
    const previous = history.value[history.value.length - 1];
    if (!previous) return;
    cancel();
    history.value = history.value.slice(0, -1);
    removed.value = previous.removed;
    inputs.commit(previous.pins);
  }

  function reset(): void {
    cancel();
    chosen.value = null;
    history.value = [];
    removed.value = new Set();
  }

  return {
    on,
    chosen,
    shown,
    removed,
    canUndo: computed(() => history.value.length > 0),
    begin,
    to,
    end,
    cancel,
    remove,
    undo,
    reset,
  };
}

export type PlacePins = ReturnType<typeof usePlacePins>;
