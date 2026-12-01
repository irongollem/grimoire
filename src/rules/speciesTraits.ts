import type { ClassFeature } from "../types/feature.types.ts";
import type { SpeciesFeatureMap, SpeciesSubrace, SpeciesTraitDraft } from "../types/species.types.ts";
import { parseMechanics } from "./features/mechanics.ts";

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

/** A `features` map listing these ids at level 1; empty for none. A species' traits go through `featureMapOfDrafts`. */
export function featureMapOf(ids: readonly string[]): SpeciesFeatureMap {
  return ids.length === 0 ? {} : { "1": [...ids] };
}

/** The level each id is first listed at (a trait listed at several levels is gained at the lowest). */
export function traitLevelsOf(map: SpeciesFeatureMap | null | undefined): Map<string, number> {
  const levels = new Map<string, number>();
  if (!map) return levels;
  for (const key of Object.keys(map)) {
    const level = Number(key);
    const ids = map[key];
    if (!Number.isInteger(level) || level < 1 || !Array.isArray(ids)) continue;
    for (const id of ids) if (typeof id === "string" && (levels.get(id) ?? Infinity) > level) levels.set(id, level);
  }
  return levels;
}

/** A `features` map listing each saved row at its draft's level (`ids[i]` is the row of `drafts[i]`). */
export function featureMapOfDrafts(drafts: readonly Pick<SpeciesTraitDraft, "level">[], ids: readonly string[]): SpeciesFeatureMap {
  const map: SpeciesFeatureMap = {};
  ids.forEach((id, i) => {
    const level = String(drafts[i]?.level ?? 1);
    (map[level] ??= []).push(id);
  });
  return map;
}

/**
 * A dedicated feature row (a species' trait, a background's feature) as the editor holds it: a draft keeping the row's
 * id, so a save updates it in place. The mechanics are parsed and copied, never trusted as stored. `level` is where the
 * species' map lists the row; a background's feature has none.
 */
export function traitDraftOf(row: ClassFeature, level?: number): SpeciesTraitDraft {
  return {
    id: row.id,
    ...(level === undefined ? {} : { level }),
    name: row.name,
    description: row.description ?? "",
    mechanics: JSON.parse(JSON.stringify(parseMechanics(row.mechanics).mechanics)),
  };
}
