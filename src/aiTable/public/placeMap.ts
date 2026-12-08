import { hasAnyMapLayer, type MapStackSource } from "../../lib/locations/mapStack.ts";
import type { Location } from "../../types/location.types.ts";

/** The fields `hasAnyMapLayer` reads: whether a place has a picture, a drawing or a blank grid. */
export type MapLayerFields = MapStackSource;

export type PlaceForMap = Pick<Location, "id" | "parent_id"> & MapLayerFields;

/**
 * The place whose map the story's place is on: the place itself when it has a map layer, else the site whose map traces
 * it as a room (`tracedIn`: a room's id to the site that traces it, from `location_map_regions`). Never an ancestor:
 * a building in a mapped city is not on the city's map, and a map is not "inherited" down the tree (#1419). Null when
 * neither has a map layer, or the site is not among `byId`.
 */
export function siteOf(
  placeId: string | null,
  byId: ReadonlyMap<string, PlaceForMap>,
  tracedIn: ReadonlyMap<string, string>,
): string | null {
  if (placeId === null) return null;
  const place = byId.get(placeId);
  if (place && hasAnyMapLayer(place)) return place.id;
  const siteId = tracedIn.get(placeId);
  if (siteId === undefined) return null;
  const site = byId.get(siteId);
  return site && hasAnyMapLayer(site) ? site.id : null;
}

/**
 * The room to hand to the story when a room on the map is chosen, or null when nothing should happen: a turn is being
 * answered, nothing was chosen, it is the room the party is already in, or the doors do not lead there. A null
 * `reachable` makes no claim about the doors (a site with none drawn), so every room may be chosen.
 */
export function goTarget(input: {
  busy: boolean;
  currentRoomId: string | null;
  clickedRoomId: string | null;
  reachable: ReadonlySet<string> | null;
}): string | null {
  const { busy, currentRoomId, clickedRoomId, reachable } = input;
  if (busy || clickedRoomId === null) return null;
  if (clickedRoomId === currentRoomId) return null;
  if (reachable !== null && !reachable.has(clickedRoomId)) return null;
  return clickedRoomId;
}
