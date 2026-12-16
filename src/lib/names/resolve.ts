import type { Biome } from "./biome";
import type { Era } from "./eras";
import { humanCulture } from "./defaults";

/** One link of the pin chain: the culture a place or faction pins (or null) and the name to show for it. */
export interface CulturePin {
  cultureId: string | null;
  label: string;
}

/** Where a resolved culture came from, so the card can say so. */
export interface ResolvedCulture {
  cultureId: string;
  from: "pin" | "species" | "biome";
  pinLabel?: string;
}

/** The neutral biome used when a place says nothing: grassland, the grid's plainest row, rather than inventing a region. */
const NEUTRAL_BIOME: Biome = "grassland";

/**
 * Picks the culture: the nearest pin whose culture exists, else the species' own culture if it exists, else the human
 * grid for the biome and era. A pin to a culture that is switched off or deleted is passed over, not stopped at, so
 * the next pin up the chain (or the species) still gets its say. `exists` says whether a culture id resolves.
 */
export function resolveCulture(input: {
  pins: readonly CulturePin[];
  speciesCultureId: string | null;
  biome: Biome | null;
  era: Era;
  exists: (cultureId: string) => boolean;
}): ResolvedCulture {
  const pin = input.pins.find((p) => p.cultureId !== null && input.exists(p.cultureId));
  if (pin?.cultureId) return { cultureId: pin.cultureId, from: "pin", pinLabel: pin.label };
  if (input.speciesCultureId !== null && input.exists(input.speciesCultureId)) return { cultureId: input.speciesCultureId, from: "species" };
  return { cultureId: humanCulture(input.biome ?? NEUTRAL_BIOME, input.era), from: "biome" };
}

const MAX_DEPTH = 64;

/** The pins of a place and its ancestors, nearest first, each labelled with its place's name; stops on a cycle or a missing parent. */
export function pinsFromPlaceChain(
  place: { id: string; name: string; parent_id: string | null; name_culture_id: string | null },
  placesById: ReadonlyMap<string, { id: string; name: string; parent_id: string | null; name_culture_id: string | null }>,
): CulturePin[] {
  const pins: CulturePin[] = [];
  const seen = new Set<string>();
  let current: typeof place | undefined = place;
  while (current && !seen.has(current.id) && pins.length < MAX_DEPTH) {
    seen.add(current.id);
    pins.push({ cultureId: current.name_culture_id, label: current.name });
    current = current.parent_id ? placesById.get(current.parent_id) : undefined;
  }
  return pins;
}
