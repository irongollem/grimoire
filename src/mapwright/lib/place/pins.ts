/*
 * The child places a DM puts on a rolled map (#1456, decision 7: a pin always stands for a child place). A pin
 * the generator is built around lives in the recipe, in metres; `locations.map_pins` holds where it shows on the
 * kept picture, as a fraction of the sheet. A pin the Atlas put on the picture is carried as it is until the DM
 * moves it here.
 */
import { pointInRing } from "@/mapwright/lib/town/geom";
import { SHEET_HEIGHT, SHEET_WIDTH } from "@/mapwright/public/ink";
import type { TownNote } from "@/mapwright/public/town";
import type { Pin, Point, View } from "@/mapwright/public/types";
import type { LocationType, MapPin } from "@/types/location.types";

const TALL = SHEET_HEIGHT / SHEET_WIDTH;
/** Metres under which a pin is where the recipe says: the fraction it went through does not come back exact. */
const SAME = 1;
const EDGE = 1e-9;

/** A pin's mark in CSS pixels: what is drawn, and so what a tap has to hit. */
export const PIN_RADIUS = { plain: 6, chosen: 9, outline: 1 } as const;

export interface ChildPlace {
  id: string;
  name: string;
  location_type: LocationType;
  image_url: string | null;
}

/** A child place as it stands on the sheet now. */
export interface ShownPin {
  placeId: string;
  name: string;
  at: Point;
}

export function metresOfPin(pin: Pick<MapPin, "x" | "y">, view: View): Point {
  return [view.cx + (pin.x - 0.5) * view.width, view.cy + (pin.y - 0.5) * view.width * TALL];
}

export function fractionOfPoint([x, y]: Point, view: View): { x: number; y: number } {
  return { x: 0.5 + (x - view.cx) / view.width, y: 0.5 + (y - view.cy) / (view.width * TALL) };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** `max` is how far out the map's recipe parser takes a point; a town's and a land's differ. */
const coord = (v: number, max: number) => Math.max(-max, Math.min(max, Math.round(v * 10) / 10));

/**
 * The places standing on the sheet: the recipe's pins where they are, and the place's other pins where the
 * picture has them. `storedView` is the view the current picture was drawn with; without one (a picture
 * Mapwright did not draw) a pin keeps its spot on the sheet, whatever is drawn under it.
 */
export function shownPins(input: {
  recipePins: readonly Pin[];
  rowPins: readonly MapPin[];
  removed: ReadonlySet<string>;
  places: readonly ChildPlace[];
  storedView: View | null;
  view: View;
}): ShownPin[] {
  const names = new Map(input.places.map((p) => [p.id, p.name]));
  const shown = new Map<string, ShownPin>();
  for (const pin of input.rowPins) {
    const placeId = pin.child_location_id;
    if (input.removed.has(placeId)) continue;
    const at = metresOfPin(pin, input.storedView ?? input.view);
    shown.set(placeId, { placeId, name: names.get(placeId) ?? pin.child_name, at });
  }
  for (const pin of input.recipePins) {
    const placeId = pin.locationId;
    if (!placeId) continue;
    const name = names.get(placeId) ?? shown.get(placeId)?.name;
    if (name !== undefined) shown.set(placeId, { placeId, name, at: [pin.x, pin.y] });
  }
  return [...shown.values()];
}

/** Metres: how far a landmark's own pin may stand from the middle of what was tapped. */
const ON_IT = 2;

/**
 * The place a tapped building or landmark already is: one whose pin stands on it. A district's pin stands among
 * buildings without being any of them.
 */
export function placeOn(
  target: { at: Point; rings: readonly Point[][] },
  pins: readonly ShownPin[],
  places: readonly ChildPlace[],
): string | null {
  const districts = new Set(places.filter((place) => place.location_type === "district").map((place) => place.id));
  const on = ({ at: [x, y] }: ShownPin) => {
    const [dx, dy] = [x - target.at[0], y - target.at[1]];
    return dx * dx + dy * dy <= ON_IT * ON_IT || target.rings.some((ring) => pointInRing(ring, x, y));
  };
  return pins.find((pin) => !districts.has(pin.placeId) && on(pin))?.placeId ?? null;
}

/** The recipe's pins with this child at this spot: its own moved, or a new one. */
export function placedAt<K extends string>(
  pins: readonly Pin<K>[],
  placeId: string,
  [x, y]: Point,
  newId: string,
  maxCoord: number,
): Pin<K | "place">[] {
  const held = pins.find((pin) => pin.locationId === placeId);
  const next: Pin<K | "place"> = {
    id: held?.id ?? newId,
    kind: held?.kind ?? "place",
    x: coord(x, maxCoord),
    y: coord(y, maxCoord),
    locationId: placeId,
  };
  return held ? pins.map((pin) => (pin === held ? next : pin)) : [...pins, next];
}

export function withoutPlace<K extends string>(pins: readonly Pin<K>[], placeId: string): Pin<K>[] {
  return pins.filter((pin) => pin.locationId !== placeId);
}

/**
 * The recipe's pins brought in line with the pins the Atlas holds for the kept picture: one dragged there moves,
 * one taken off there goes. Null when they already agree. A pin kept at the sheet's edge because it lay beyond
 * it still agrees.
 */
export function reconciledPins<K extends string>(
  recipePins: readonly Pin<K>[],
  rowPins: readonly MapPin[],
  storedView: View,
  maxCoord: number,
): Pin<K>[] | null {
  const byPlace = new Map(rowPins.map((pin) => [pin.child_location_id, pin]));
  let changed = false;
  const next = recipePins.flatMap((pin) => {
    if (!pin.locationId) return [pin];
    const row = byPlace.get(pin.locationId);
    if (!row) {
      changed = true;
      return [];
    }
    const at = fractionOfPoint([pin.x, pin.y], storedView);
    const [x, y] = metresOfPin(row, storedView);
    const [wx, wy] = metresOfPin({ x: clamp01(at.x), y: clamp01(at.y) }, storedView);
    if (Math.abs(x - wx) <= SAME && Math.abs(y - wy) <= SAME) return [pin];
    changed = true;
    return [{ ...pin, x: coord(x, maxCoord), y: coord(y, maxCoord) }];
  });
  return changed ? next : null;
}

/**
 * `map_pins` for the picture being kept: the carried ones, less those taken off, with the recipe's pins where the
 * new view shows them. `clamped` counts the recipe's pins that lie beyond the sheet and were put on its edge.
 */
export function keptPins(input: {
  carried: readonly MapPin[];
  recipePins: readonly Pin[];
  removed: ReadonlySet<string>;
  places: readonly ChildPlace[];
  /** The places the party may see. A new pin of any other is hidden; a pin already there keeps its own setting. */
  revealed: ReadonlySet<string>;
  view: View;
}): { pins: MapPin[]; clamped: number } {
  const out = new Map(
    input.carried.filter((pin) => !input.removed.has(pin.child_location_id)).map((pin) => [pin.child_location_id, pin]),
  );
  const places = new Map(input.places.map((p) => [p.id, p]));
  let clamped = 0;
  for (const pin of input.recipePins) {
    const placeId = pin.locationId;
    if (!placeId) continue;
    const held = out.get(placeId);
    const place = places.get(placeId);
    if (!held && !place) continue;
    const at = fractionOfPoint([pin.x, pin.y], input.view);
    if (at.x < -EDGE || at.x > 1 + EDGE || at.y < -EDGE || at.y > 1 + EDGE) clamped++;
    const spot = { x: clamp01(at.x), y: clamp01(at.y) };
    out.set(
      placeId,
      held
        ? { ...held, ...spot }
        : {
            child_location_id: placeId,
            child_name: place!.name,
            child_type: place!.location_type,
            child_image_url: place!.image_url,
            ...spot,
            visible_to_players: input.revealed.has(placeId),
          },
    );
  }
  return { pins: [...out.values()], clamped };
}

/** A kept recipe's pins where the Atlas has them now: it may have moved or removed one since the map was kept. */
export function pinsAsNow<P extends Parameters<typeof reconciledPins>[0][number]>(
  pins: P[],
  keptView: Parameters<typeof reconciledPins>[2] | undefined,
  mapPins: Parameters<typeof reconciledPins>[1],
  maxCoord: number,
): P[] {
  return (keptView ? (reconciledPins(pins, mapPins, keptView, maxCoord) as P[] | null) : null) ?? pins;
}

const PIN_NOTES: Partial<Record<TownNote["kind"], string>> = {
  "pin-in-water": "That pin stands in the water.",
  "house-in-water": "That house stands in water or on bare ground, so it is not drawn.",
  "house-in-lock": "A lock holds that ground, so the house is not drawn.",
  "house-unplaced": "A wall, a road, bare ground or another house is on that spot, so the house is not drawn.",
};

/** What the town says of one pin, in the DM's words; null when it has nothing to say. */
export function pinNote(notes: readonly TownNote[] | undefined, pinId: string): string | null {
  const said = notes?.find((note) => note.ref === pinId && PIN_NOTES[note.kind]);
  return said ? PIN_NOTES[said.kind]! : null;
}
