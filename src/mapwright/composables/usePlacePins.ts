/*
 * The Roll a map screen's places (#1456): the place's children, dropped on the map as pins. A tap with a child
 * chosen puts it there, a pin is dragged to move it, Remove takes it off and Undo goes back. With none chosen, a
 * tap on the map asks what stands there, to make it a place (`lib/place/madePlace.ts`); the places so made are
 * drafts here until Keep writes them. The rules of what is shown and kept are `lib/place/pins.ts`.
 */
import { computed, ref, shallowRef } from "vue";
import { landmarkPinFor, type MadePlace, type PlaceTarget } from "@/mapwright/lib/place/madePlace";
import { PIN_RADIUS, placeOn, placedAt, shownPins, withoutPlace, type ChildPlace, type ShownPin } from "@/mapwright/lib/place/pins";
import type { Pin, Point, View } from "@/mapwright/public/types";
import type { MapPin } from "@/types/location.types";

/** `K` is the map's pin kinds, "place" (a child with no other mark) among them. */
export interface PlacePinsInputs<K extends string> {
  recipePins: () => readonly Pin<K>[];
  /** The pins the place held when the screen opened. */
  rowPins: () => readonly MapPin[];
  places: () => readonly ChildPlace[];
  storedView: () => View | null;
  /** The view on screen; null before the first picture. */
  view: () => View | null;
  commit: (next: Pin<K>[]) => void;
  newId: () => string;
  /** Metres: how far out this map's recipe takes a pin (its brush palette's `maxCoord`). */
  maxCoord: number;
  /** A tap on the map with no place chosen; `slop` is how far a finger may miss, in metres. */
  tapped?: (at: Point, slop: number) => void;
}

interface Step<K extends string> {
  pins: Pin<K>[];
  removed: ReadonlySet<string>;
  made: readonly MadePlace[];
}

export function usePlacePins<K extends string>(inputs: PlacePinsInputs<K | "place">) {
  const active = ref(false);
  const chosen = ref<string | null>(null);
  /** Children whose Atlas pin the DM took off. */
  const removed = shallowRef<ReadonlySet<string>>(new Set());
  const history = shallowRef<Step<K | "place">[]>([]);
  /** The pin under the finger, drawn where it is being taken. */
  const drag = shallowRef<{ placeId: string; at: Point } | null>(null);

  /** The places made here and not yet written, the taken-off ones gone. */
  const made = shallowRef<readonly MadePlace[]>([]);
  // A house is not held by the generator, so its draft has no pin in the recipe.
  const houses = () => made.value.filter((place) => place.target.kind === "house");
  const isHouse = (id: string) => houses().some((place) => place.id === id);
  /** The place's children and the drafts: everything that can stand on the sheet. */
  const places = computed<ChildPlace[]>(() => [
    ...inputs.places(),
    ...made.value.map(({ id, name, location_type }) => ({ id, name, location_type, image_url: null })),
  ]);

  const shown = computed<ShownPin[]>(() => {
    const view = inputs.view();
    if (!view) return [];
    const pins = shownPins({
      recipePins: [
        ...inputs.recipePins(),
        ...houses().map((place) => ({ id: place.id, kind: "place", x: place.target.at[0], y: place.target.at[1], locationId: place.id })),
      ],
      rowPins: inputs.rowPins(),
      removed: removed.value,
      places: places.value,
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
    // A made house's pin stays on its roof: dragged elsewhere it would no longer be that house.
    if (dragged && held && !isHouse(held)) drag.value = { placeId: held, at: point };
  }

  const step = (): Step<K | "place"> => ({ pins: [...inputs.recipePins()], removed: removed.value, made: made.value });

  function put(placeId: string, at: Point): void {
    history.value = [...history.value, step()];
    removed.value = new Set([...removed.value].filter((id) => id !== placeId));
    inputs.commit(placedAt(inputs.recipePins(), placeId, at, inputs.newId(), inputs.maxCoord));
  }

  function end(): void {
    if (!start) return;
    const from = start;
    const pin = held;
    const moved = drag.value;
    cancel();
    if (moved) put(moved.placeId, moved.at);
    else if (!pin && !dragged) {
      if (!chosen.value) inputs.tapped?.(from, slop);
      else if (!isHouse(chosen.value)) put(chosen.value, from);
      else chosen.value = null;
    }
  }

  /** A building that already is a place is chosen rather than offered again. */
  function alreadyPlace(target: PlaceTarget): boolean {
    const found = placeOn(target, shown.value, places.value);
    if (found) chosen.value = found;
    return found !== null;
  }

  /** A new place from what was tapped. A landmark's pin goes into the recipe, so the town keeps it there. */
  function make(place: MadePlace): void {
    cancel();
    if (alreadyPlace(place.target)) return;
    history.value = [...history.value, step()];
    made.value = [...made.value, place];
    const pin = landmarkPinFor(place, inputs.newId());
    // Only a town taps to make a place, so the landmark's kind is one of this map's.
    if (pin) inputs.commit([...inputs.recipePins(), pin as Pin<K | "place">]);
  }

  /** The mark a place on the map carries; a pin only the Atlas holds is a plain "place". Null off the map. */
  function kindOf(placeId: string): K | "place" | null {
    const pin = inputs.recipePins().find((p) => p.locationId === placeId);
    if (pin) return pin.kind;
    return shown.value.some((p) => p.placeId === placeId) ? "place" : null;
  }

  /** Marks the chosen place as something else. One only the Atlas holds gets a recipe pin where it stands. */
  function setKind(kind: K | "place"): void {
    const id = chosen.value;
    if (!id || isHouse(id) || kindOf(id) === kind) return;
    const standing = shown.value.find((pin) => pin.placeId === id);
    if (!standing) return;
    cancel();
    history.value = [...history.value, step()];
    const held = inputs.recipePins();
    const pins = held.some((pin) => pin.locationId === id)
      ? held
      : placedAt(held, id, standing.at, inputs.newId(), inputs.maxCoord);
    inputs.commit(pins.map((pin) => (pin.locationId === id ? { ...pin, kind } : pin)));
  }

  function remove(): void {
    const id = chosen.value;
    if (!id || !shown.value.some((pin) => pin.placeId === id)) return;
    cancel();
    history.value = [...history.value, step()];
    if (inputs.rowPins().some((pin) => pin.child_location_id === id)) removed.value = new Set([...removed.value, id]);
    const house = isHouse(id);
    // Taking a made place off the map is un-making it: nothing of it has been written.
    if (made.value.some((place) => place.id === id)) {
      made.value = made.value.filter((place) => place.id !== id);
      chosen.value = null;
    }
    // A house draft is not in the recipe, so there is nothing to redraw.
    if (!house) inputs.commit(withoutPlace(inputs.recipePins(), id));
  }

  function undo(): void {
    const previous = history.value[history.value.length - 1];
    if (!previous) return;
    cancel();
    history.value = history.value.slice(0, -1);
    removed.value = previous.removed;
    made.value = previous.made;
    if (chosen.value && !places.value.some((place) => place.id === chosen.value)) chosen.value = null;
    // Making or unmaking a house changes no pin, and a redraw of the same town would only flicker.
    if (JSON.stringify(previous.pins) !== JSON.stringify(inputs.recipePins())) inputs.commit(previous.pins);
  }

  function reset(): void {
    cancel();
    chosen.value = null;
    history.value = [];
    removed.value = new Set();
    made.value = [];
  }

  return {
    on,
    chosen,
    shown,
    removed,
    made,
    places,
    make,
    alreadyPlace,
    canUndo: computed(() => history.value.length > 0),
    begin,
    to,
    end,
    cancel,
    kindOf,
    // A method, so that a town's or a land's tool still passes as `PlacePins`, which any kind fits.
    setKind(kind: K | "place"): void {
      setKind(kind);
    },
    remove,
    undo,
    reset,
  };
}

export type PlacePins = ReturnType<typeof usePlacePins<string>>;
