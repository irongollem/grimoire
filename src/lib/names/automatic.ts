import type { Biome } from "./biome";
import type { Era } from "./eras";
import { resolveCulture, type CulturePin } from "./resolve";
import type { NameCulture } from "./types";

export interface AutomaticCulture {
  culture: NameCulture | null;
  from: "pin" | "species" | "biome";
  /** The pin's label (a place's or faction's name) when `from` is "pin". */
  pinLabel?: string;
}

/**
 * The culture the picks lead to (#1449): the nearest pin whose culture is switched on, else the species' own if it is,
 * else the human grid for the biome and era, then any culture there is when even the grid's is missing, so a name can
 * still be built. Shared by the Name card and the NPC card's die, so they cannot disagree.
 */
export function automaticCulture(input: {
  pins: readonly CulturePin[];
  speciesCultureId: string | null;
  biome: Biome | null;
  era: Era;
  cultureById: (id: string) => NameCulture | null;
  all: readonly NameCulture[];
}): AutomaticCulture {
  const resolved = resolveCulture({ pins: input.pins, speciesCultureId: input.speciesCultureId, biome: input.biome, era: input.era, exists: (id) => input.cultureById(id) !== null });
  const direct = input.cultureById(resolved.cultureId);
  if (direct) return { culture: direct, from: resolved.from, pinLabel: resolved.pinLabel };
  // Only the grid's own culture can be missing here: any pin or species that won was checked to exist.
  return { culture: input.all[0] ?? null, from: "biome" };
}
