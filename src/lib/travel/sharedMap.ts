import { distanceBetween, type ImageSize } from "../locations/mapScale.ts";
import type { MapPin, MapScale } from "../../types/location.types.ts";

/**
 * The map two places share, and the straight line across it (#1222). Relative imports with `.ts` on purpose: the
 * AI table's edge function (Deno) reads this file too, so the Atlas and the narrator cannot disagree about how far
 * apart two pins are. Nothing here may reach for `@/` or a Vite-only module.
 */

export interface SharedMap {
  /** The place whose map shows both: the nearest place both lie inside. */
  mapId: string;
  /** Each end and the places it lies inside, nearest first, up to (not including) the shared place. */
  fromBranch: string[];
  toBranch: string[];
}

export function chainOf(id: string, parentOf: (id: string) => string | null): string[] {
  const chain: string[] = [];
  const seen = new Set<string>();
  for (let at: string | null = id; at !== null && !seen.has(at); at = parentOf(at)) {
    chain.push(at);
    seen.add(at);
  }
  return chain;
}

/**
 * The map two places would both be pinned on: that of the nearest place both lie inside. Null when they share no
 * such place, and when one lies inside the other (a room and its own town are not a journey apart).
 */
export function sharedMapOf(fromId: string, toId: string, parentOf: (id: string) => string | null): SharedMap | null {
  const fromChain = chainOf(fromId, parentOf);
  const toChain = chainOf(toId, parentOf);
  const mapId = fromChain.find((id) => toChain.includes(id));
  if (mapId === undefined || mapId === fromId || mapId === toId) return null;
  return { mapId, fromBranch: fromChain.slice(0, fromChain.indexOf(mapId)), toBranch: toChain.slice(0, toChain.indexOf(mapId)) };
}

/** The pin that stands for an end on the shared map: its own, else that of the nearest place it lies inside. */
export function pinOf(branch: readonly string[], pins: readonly MapPin[]): MapPin | null {
  for (const id of branch) {
    const pin = pins.find((p) => p.child_location_id === id);
    if (pin) return pin;
  }
  return null;
}

/**
 * The straight line between the two ends' pins on the shared map, in the scale's unit. Null when it cannot be
 * measured: no scale, no picture size yet, either end without a pin, or both ends under one pin.
 */
export function straightLineOnMap(input: {
  shared: SharedMap;
  pins: readonly MapPin[];
  scale: MapScale | null;
  size: ImageSize | null;
}): { distance: number; unit: "mi" | "km"; from: MapPin; to: MapPin } | null {
  if (input.scale === null || input.size === null) return null;
  const from = pinOf(input.shared.fromBranch, input.pins);
  const to = pinOf(input.shared.toBranch, input.pins);
  if (from === null || to === null || from.child_location_id === to.child_location_id) return null;
  const distance = distanceBetween(from, to, input.scale, input.size);
  return distance === null ? null : { distance, unit: input.scale.unit, from, to };
}
