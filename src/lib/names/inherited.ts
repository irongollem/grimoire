import { pinsFromPlaceChain } from "./resolve";

type PinPlace = { id: string; name: string; parent_id: string | null; name_culture_id: string | null };

/** What a place with no pin of its own inherits: the nearest ancestor's pin, with that ancestor's name, or nothing (the automatic pick). */
export function inheritedPin(
  parentId: string | null,
  placesById: ReadonlyMap<string, PinPlace>,
): { cultureId: string; from: string } | null {
  const parent = parentId === null ? undefined : placesById.get(parentId);
  if (!parent) return null;
  const pin = pinsFromPlaceChain(parent, placesById).find((p) => p.cultureId !== null);
  return pin?.cultureId ? { cultureId: pin.cultureId, from: pin.label } : null;
}
