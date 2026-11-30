import type { ClassFeature } from "../types/feature.types.ts";
import type { SpeciesFeatureMap, SpeciesSubrace } from "../types/species.types.ts";

/**
 * A species' traits are `class_features` rows listed by id in its `features` map (#911 wave 3a). These helpers read
 * the map; the rows themselves come from `useSpeciesTraits`.
 */

/** The ids a map lists, lowest level first and in listed order within a level, each once. */
export function traitIdsOf(map: SpeciesFeatureMap | null | undefined): string[] {
  if (!map) return [];
  const levels = Object.keys(map)
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  const seen = new Set<string>();
  for (const level of levels) {
    const ids = map[String(level)];
    if (Array.isArray(ids)) for (const id of ids) if (typeof id === "string") seen.add(id);
  }
  return [...seen];
}

/** The rows a map lists; an id with no readable row is left out. */
export function traitRowsOf(map: SpeciesFeatureMap | null | undefined, rowsById: ReadonlyMap<string, ClassFeature>): ClassFeature[] {
  return traitIdsOf(map).flatMap((id) => {
    const row = rowsById.get(id);
    return row ? [row] : [];
  });
}

/** Every id a species lists, its own and each subrace's. */
export function speciesTraitIds(species: { features?: SpeciesFeatureMap | null; subraces?: readonly Pick<SpeciesSubrace, "features">[] | null }): string[] {
  const ids = new Set(traitIdsOf(species.features));
  for (const sub of species.subraces ?? []) for (const id of traitIdsOf(sub.features)) ids.add(id);
  return [...ids];
}

/** A `features` map listing these ids at level 1, the one level a species' traits are granted at; empty for none. */
export function featureMapOf(ids: readonly string[]): SpeciesFeatureMap {
  return ids.length === 0 ? {} : { "1": [...ids] };
}
