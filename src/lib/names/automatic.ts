import { humanCulture } from "./defaults";
import type { Biome, Era } from "./biome";
import { resolveCulture, type CulturePin } from "./resolve";
import type { NameCulture } from "./types";

export interface AutomaticCulture {
  culture: NameCulture | null;
  from: "pin" | "species" | "biome";
  /** The pin's label (a place's or faction's name) when `from` is "pin". */
  pinLabel?: string;
}

/**
 * The culture the picks lead to (#1449): the nearest pin, else the species' own, else the human grid for the biome and
 * era. A pin or species to a culture that is not switched on falls back to the grid, then to any culture there is, so
 * a name can still be built. Shared by the Name card and the NPC card's die, so they cannot disagree.
 */
export function automaticCulture(input: {
  pins: readonly CulturePin[];
  speciesCultureId: string | null;
  biome: Biome | null;
  era: Era;
  cultureById: (id: string) => NameCulture | null;
  all: readonly NameCulture[];
}): AutomaticCulture {
  const resolved = resolveCulture({ pins: input.pins, speciesCultureId: input.speciesCultureId, biome: input.biome, era: input.era });
  const direct = input.cultureById(resolved.cultureId);
  if (direct) return { culture: direct, from: resolved.from, pinLabel: resolved.pinLabel };
  const grid = humanCulture(input.biome ?? "grassland", input.era);
  return { culture: input.cultureById(grid) ?? input.all[0] ?? null, from: "biome" };
}
