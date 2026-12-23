/**
 * Which map the Atlas puts on the table for a place (#1460): its own, the nearest one above it that holds it (with
 * the place lit on it, frame 07, or waiting to be pinned, frame 08), or the stand-in (frame 09); a room is its site's plan with the room lit (frame 27). Pure: the rows are
 * read by `useResolvedMap`.
 */
import { pinOf } from "@/lib/travel/sharedMap";
import { parseWindow, windowHost, windowPins } from "@/mapwright/public/window";
import type { Location, MapPin } from "@/types/location.types";
import { canPinOn } from "./mapPins";
import { hasAnyMapLayer, type MapStackSource } from "./mapStack";
import { isInteriorType, isSiteType } from "./tiers";

export type ResolveRow = MapStackSource &
  Pick<Location, "id" | "name" | "parent_id" | "location_type" | "is_battle_map" | "map_recipe" | "map_pins">;

export type Lit =
  /** `exact: false` is the pin of a place between this one and the map's place. */
  | { kind: "pin"; pin: MapPin; exact: boolean }
  | null;

export type ResolvedMap =
  | { kind: "own"; placeId: string }
  | { kind: "borrowed"; hostId: string; lit: Lit; canPin: boolean }
  /** A room or grounds of a site: the site's own plan, with this place's region lit (frame 27). Never offers a pin. */
  | { kind: "plan"; hostId: string; litRoomId: string }
  | { kind: "standin" };

/** Picture, drawing or blank grid, and not a battle map. All a slim row can tell. */
export function hasMapLayers(row: MapStackSource & Pick<Location, "is_battle_map">): boolean {
  return !row.is_battle_map && hasAnyMapLayer(row);
}

const byIdOf = (rows: readonly ResolveRow[]) => new Map(rows.map((row) => [row.id, row]));

/** `hasMapLayers`, or a window whose host still has a recipe. `above` = the rows above `row`, nearest first. */
export function hasOwnMap(row: ResolveRow, above: readonly ResolveRow[]): boolean {
  if (hasMapLayers(row)) return true;
  return !row.is_battle_map && !!parseWindow(row.map_recipe) && !!windowHost(row, byIdOf(above));
}

/** The pins a row's map shows: its own, or for a window those of the map it looks at. */
function shownPins(row: ResolveRow, above: readonly ResolveRow[]): MapPin[] {
  const window = row.map_url ? null : parseWindow(row.map_recipe);
  const on = window ? windowHost(row, byIdOf(above)) : null;
  return window && on ? windowPins(on.place.map_pins, on.view, window, row.id) : row.map_pins;
}

/** A room or grounds is a region of the plan of the site it sits in, not a place on a map beside it (frame 27). */
export function isRoomOf(
  place: Pick<Location, "parent_id" | "location_type">,
  host: Pick<Location, "id" | "location_type">,
): boolean {
  return place.parent_id === host.id && isInteriorType(place.location_type) && isSiteType(host.location_type);
}

/** The pin that marks `place` on `host`'s map. `between` = the places between the two, nearest first. */
export function litOn(
  place: Pick<Location, "id">,
  between: ReadonlyArray<Pick<Location, "id">>,
  pins: readonly MapPin[],
): Lit {
  const pin = pinOf([place.id, ...between.map((row) => row.id)], pins);
  return pin ? { kind: "pin", pin, exact: pin.child_location_id === place.id } : null;
}

/** `hasChildren`: the place holds places of its own, which decides whether the Pins tool would offer it. */
export function resolveMap(place: ResolveRow, above: readonly ResolveRow[], hasChildren = false): ResolvedMap {
  if (hasOwnMap(place, above)) return { kind: "own", placeId: place.id };
  const at = above.findIndex((row, i) => hasOwnMap(row, above.slice(i + 1)));
  if (at === -1) return { kind: "standin" };
  const host = above[at];
  const between = above.slice(0, at);
  if (isRoomOf(place, host)) return { kind: "plan", hostId: host.id, litRoomId: place.id };
  const lit = litOn(place, between, shownPins(host, above.slice(at + 1)));
  const exact = lit?.kind === "pin" && lit.exact;
  return { kind: "borrowed", hostId: host.id, lit, canPin: !exact && canPinOn(place, host, between, hasChildren) };
}
