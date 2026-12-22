/*
 * The Roll a map screen's places (#1456): the place's children, dropped on the map as pins. A tap with a child
 * chosen puts it there, a pin is dragged to move it, Remove takes it off and Undo goes back. With none chosen, a
 * tap on the map asks what stands there, to make it a place (`lib/place/madePlace.ts`); the places so made are
 * drafts here until Keep writes them. The rules of what is shown and kept are `lib/place/pins.ts`.
 *
 * A land can also hand it the places the generator invented (`marks`, `lib/land/edits.ts`) and the DM's edits to
 * them (`edits`, `commitEdits`): such a place is chosen, dragged, renamed and taken off by the same gestures, and the
 * same Undo goes back over both. It is never a pin (a pin stands for a child place); its edit is a `LandEdit`. A town
 * hands in none of these and behaves as it always did.
 */
import { computed, ref, shallowRef } from "vue";
import type { InventedMark } from "@/mapwright/lib/land/edits";
import { madePin, type MadePlace, type PlaceTarget } from "@/mapwright/lib/place/madePlace";
import { PIN_RADIUS, placeOn, placedAt, shownPins, withoutPlace, type ChildPlace, type ShownPin } from "@/mapwright/lib/place/pins";
import type { LandEdit } from "@/mapwright/public/land";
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
  /** The places the land invented, by the id an edit names them by; a town has none. */
  marks?: () => readonly InventedMark[];
  /** The DM's edits to those places, as recorded in the recipe. */
  edits?: () => readonly LandEdit[];
  commitEdits?: (next: LandEdit[]) => void;
}

/** The longest name an edit may carry (`parseLandEdits`). */
export const MARK_NAME_MAX = 80;

interface Step<K extends string> {
  pins: Pin<K>[];
  removed: ReadonlySet<string>;
  made: readonly MadePlace[];
  edits: readonly LandEdit[];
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
  /**
   * A house's pin carries its building, and a cut's marks the ground its battle map was taken from: neither is
   * moved, or it would no longer say what it says.
   */
  const isFixed = (id: string) => inputs.recipePins().some((pin) => pin.locationId === id && (pin.kind === "house" || pin.kind === "cut"));
  /** The place's children and the drafts: everything that can stand on the sheet. */
  const places = computed<ChildPlace[]>(() => [
    ...inputs.places(),
    ...made.value.map(({ id, name, location_type }) => ({ id, name, location_type, image_url: null })),
  ]);

  /**
   * The invented places as the DM's edits leave them: a removed one is not here, a renamed or moved one is where and
   * as they left it even before the land is drawn again (the picture catches up with the same answer), and the one
   * being dragged follows the pointer.
   */
  const invented = computed<InventedMark[]>(() => {
    const edits = inputs.edits?.() ?? [];
    const moving = drag.value;
    return (inputs.marks?.() ?? []).flatMap((mark) => {
      const edit = edits.find((e) => e.of === mark.id);
      if (edit?.gone) return [];
      const at = moving?.placeId === mark.id ? moving.at : (edit?.at ?? mark.at);
      return [{ ...mark, name: edit?.name ?? mark.name, at }];
    });
  });
  const isInvented = (id: string) => invented.value.some((mark) => mark.id === id);

  const shown = computed<ShownPin[]>(() => {
    const view = inputs.view();
    if (!view) return [];
    const pins = shownPins({
      recipePins: inputs.recipePins(),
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
    // A child's pin wins over an invented place under it; the same radius rule for both.
    const nearMark = near
      ? undefined
      : invented.value
          .map((mark) => ({ mark, away: distance(mark.at, point) }))
          .filter((hit) => hit.away <= radius(hit.mark.id) * options.metresPerPixel)
          .sort((a, b) => a.away - b.away)[0];
    held = near?.pin.placeId ?? nearMark?.mark.id ?? null;
    if (held) chosen.value = held;
  }

  function to(point: Point): void {
    if (!start) return;
    if (distance(point, start) >= slop) dragged = true;
    if (dragged && held && !isFixed(held)) drag.value = { placeId: held, at: point };
  }

  const step = (): Step<K | "place"> => ({ pins: [...inputs.recipePins()], removed: removed.value, made: made.value, edits: [...(inputs.edits?.() ?? [])] });

  function put(placeId: string, at: Point): void {
    history.value = [...history.value, step()];
    removed.value = new Set([...removed.value].filter((id) => id !== placeId));
    inputs.commit(placedAt(inputs.recipePins(), placeId, at, inputs.newId(), inputs.maxCoord));
  }

  /** `edit` laid over the edits there are: one entry per `of`, the newest. */
  function edit(next: LandEdit): void {
    const held = inputs.edits?.() ?? [];
    history.value = [...history.value, step()];
    inputs.commitEdits?.(held.some((e) => e.of === next.of) ? held.map((e) => (e.of === next.of ? next : e)) : [...held, next]);
  }

  /** What an edit of `mark` carries besides what it does: its name now and, for a settlement, its tier. */
  const describe = (mark: InventedMark): Pick<LandEdit, "name" | "tier"> =>
    mark.kind === "settlement" ? { name: mark.name, tier: mark.tier as LandEdit["tier"] } : { name: mark.name };

  function putMark(id: string, to: Point): void {
    const mark = invented.value.find((m) => m.id === id);
    const clamp = (v: number) => Math.max(-inputs.maxCoord, Math.min(inputs.maxCoord, v));
    if (mark) edit({ of: id, ...describe(mark), at: [clamp(to[0]), clamp(to[1])] });
  }

  /** Gives the chosen invented place another name; an empty one keeps the name it has, and writes nothing. */
  function rename(name: string): void {
    const id = chosen.value;
    const mark = id ? invented.value.find((m) => m.id === id) : undefined;
    const next = name.trim().slice(0, MARK_NAME_MAX);
    if (!mark || next === "" || next === mark.name) return;
    cancel();
    const at = inputs.edits?.().find((e) => e.of === mark.id)?.at;
    edit({ of: mark.id, ...describe({ ...mark, name: next }), ...(at && { at }) });
  }

  function end(): void {
    if (!start) return;
    const from = start;
    const pin = held;
    const moved = drag.value;
    cancel();
    if (moved && isInvented(moved.placeId)) {
      // Back where it began is no move.
      if (distance(moved.at, from) >= slop) putMark(moved.placeId, moved.at);
    } else if (moved) put(moved.placeId, moved.at);
    else if (!pin && !dragged) {
      // An invented place is not set down by tapping: a tap elsewhere lets go of it.
      if (chosen.value && isInvented(chosen.value)) chosen.value = null;
      else if (!chosen.value) inputs.tapped?.(from, slop);
      else if (!isFixed(chosen.value)) put(chosen.value, from);
      else chosen.value = null;
    }
  }

  /** A building that already is a place is chosen rather than offered again. A cut square is not the building. */
  function alreadyPlace(target: PlaceTarget): boolean {
    const holder = inputs.recipePins().find((pin) => pin.id === target.pinned)?.locationId;
    const cuts = new Set(inputs.recipePins().flatMap((pin) => (pin.kind === "cut" ? [pin.locationId] : [])));
    const found = holder ?? placeOn(target, shown.value.filter((pin) => !cuts.has(pin.placeId)), places.value);
    if (found) chosen.value = found;
    return found !== null;
  }

  /** A new place from what was tapped. Its pin goes into the recipe, so the town keeps it there. */
  function make(place: MadePlace): void {
    cancel();
    // A cut's square takes in other places' pins without being any of them.
    if (place.target.kind !== "cut" && alreadyPlace(place.target)) return;
    history.value = [...history.value, step()];
    made.value = [...made.value, place];
    const pin = madePin(place, inputs.newId());
    // Only a town makes places from its map, so the pin's kind is one of this map's.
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
    if (!id || isFixed(id) || kindOf(id) === kind) return;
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
    if (id && isInvented(id)) {
      cancel();
      edit({ of: id, gone: true });
      chosen.value = null;
      return;
    }
    if (!id || !shown.value.some((pin) => pin.placeId === id)) return;
    cancel();
    history.value = [...history.value, step()];
    if (inputs.rowPins().some((pin) => pin.child_location_id === id)) removed.value = new Set([...removed.value, id]);
    // Taking a made place off the map is un-making it: nothing of it has been written.
    if (made.value.some((place) => place.id === id)) {
      made.value = made.value.filter((place) => place.id !== id);
      chosen.value = null;
    }
    inputs.commit(withoutPlace(inputs.recipePins(), id));
  }

  function undo(): void {
    const previous = history.value[history.value.length - 1];
    if (!previous) return;
    cancel();
    history.value = history.value.slice(0, -1);
    removed.value = previous.removed;
    made.value = previous.made;
    if (chosen.value && !places.value.some((place) => place.id === chosen.value) && !isInvented(chosen.value)) chosen.value = null;
    if (inputs.commitEdits && JSON.stringify(previous.edits) !== JSON.stringify(inputs.edits?.() ?? [])) inputs.commitEdits([...previous.edits]);
    // Taking off a pin only the Atlas holds changes no recipe pin, and a redraw of the same town would only flicker.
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
    invented,
    isInvented,
    rename,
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
