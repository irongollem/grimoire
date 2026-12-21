import type { MapPin } from "@/types/location.types";

/**
 * The two ends of the route line on the Atlas map (#1460): the party flag's pin and the selected place's own pin.
 * Null (no line) when the party is nowhere on this map, nothing is selected, the selected place is the party's
 * place, the selection has no pin here, or both stand on the same pin (the party is somewhere beneath the selection).
 */
export function atlasRoute(
  partyPlaceId: string | null,
  partyPin: MapPin | null,
  selectedId: string | null,
  pins: readonly MapPin[],
): { from: MapPin; to: MapPin; partyPlaceId: string; destinationId: string } | null {
  if (!partyPlaceId || !partyPin || !selectedId || selectedId === partyPlaceId) return null;
  const to = pins.find((p) => p.child_location_id === selectedId);
  if (!to || to.child_location_id === partyPin.child_location_id) return null;
  return { from: partyPin, to, partyPlaceId, destinationId: selectedId };
}
