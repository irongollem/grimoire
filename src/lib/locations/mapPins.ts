import { VAGUE_LOCATION_TYPES, type Location, type MapPin } from "@/types/location.types";
import { isInteriorType } from "./tiers";

/**
 * A pin carries a denormalised copy of its place's name, type and sigil so
 * players can read the map without a second location query. That copy goes
 * stale the moment the place is renamed or retyped, so every write of the pins
 * refreshes it from the live place first. A pin whose place is not among
 * `places` (deleted, or moved out of the candidate set) keeps what it has:
 * dropping it here would silently delete a DM's placement.
 */
export function refreshPinMetadata(
  pins: readonly MapPin[],
  places: ReadonlyArray<Pick<Location, "id" | "name" | "location_type" | "image_url">>,
): MapPin[] {
  if (!pins.length || !places.length) return [...pins];
  const byId = new Map(places.map((p) => [p.id, p]));
  return pins.map((pin) => {
    const place = byId.get(pin.child_location_id);
    return place
      ? {
          ...pin,
          child_type: place.location_type,
          child_name: place.name,
          child_image_url: place.image_url,
        }
      : pin;
  });
}

/** The most vague places a pin may reach through, as `getPinnableDescendants` walks them. */
const MAX_BETWEEN = 3;

/**
 * Whether `place` may be pinned on `host`'s map, with `between` the places between the two. The same rule as
 * `getPinnableDescendants`, asked from the other end: a room is placed by its region on a plan, never by a pin, and
 * only vague areas are reached through. A vague place that holds places of its own (`hasChildren`) is reached
 * through, not pinned, unless the walk is already too deep to go on.
 */
export function canPinOn(
  place: Pick<Location, "id" | "location_type">,
  host: Pick<Location, "id">,
  between: ReadonlyArray<Pick<Location, "location_type">>,
  hasChildren = false,
): boolean {
  const reachedThrough = hasChildren && VAGUE_LOCATION_TYPES.has(place.location_type) && between.length < MAX_BETWEEN;
  return (
    !reachedThrough &&
    place.id !== host.id &&
    !isInteriorType(place.location_type) &&
    between.length <= MAX_BETWEEN &&
    between.every((row) => VAGUE_LOCATION_TYPES.has(row.location_type))
  );
}
