import type { MapPin } from "@/types/location.types";

/**
 * Where the party's flag stands on the map on screen (#1460, frames 01 to 03): on the pin of the place the party is
 * at, or, when the party is somewhere beneath a pinned place (a room, an unpinned child), on the nearest pinned
 * place above it. Null when nothing on this map holds the party, or when `reveal` says the pin is not to be shown
 * (the player's screen passes the places revealed to them: README "Players see the party marker only on places
 * revealed to them").
 */
export function partyMarkerPin(
  partyPlaceId: string | null,
  pins: readonly MapPin[],
  parentOf: (id: string) => string | null,
  reveal: (pin: MapPin) => boolean = () => true,
): MapPin | null {
  const byChild = new Map(pins.map((p) => [p.child_location_id, p]));
  const seen = new Set<string>();
  let at = partyPlaceId;
  while (at && !seen.has(at)) {
    seen.add(at);
    const pin = byChild.get(at);
    if (pin) return reveal(pin) ? pin : null;
    at = parentOf(at);
  }
  return null;
}
