import type { Background } from "../types/background.types.ts";
import type { ClassFeature } from "../types/feature.types.ts";
import { traitIdsOf, traitRowsOf } from "./speciesTraits.ts";

/**
 * A background's feature is a `class_features` row of kind `background_feature`, listed in its `features` map (#911
 * wave 3b), and the origin feat it grants is a feat row it points at by id. These helpers read the map and the
 * reference; the rows come from `useBackgroundFeatures`.
 */
type FeatureSource = Pick<Background, "features" | "origin_feat">;

/** Every row id a background needs to be shown whole: the rows it lists, then its origin feat. */
export function backgroundRowIds(background: FeatureSource | null | undefined): string[] {
  if (!background) return [];
  const ids = new Set(traitIdsOf(background.features));
  if (background.origin_feat) ids.add(background.origin_feat.feature_id);
  return [...ids];
}

/** The background's feature row, the first its map lists; null for none (or a row nobody can read). */
export function backgroundFeatureOf(
  background: Pick<Background, "features"> | null | undefined,
  rowsById: ReadonlyMap<string, ClassFeature>,
): ClassFeature | null {
  return traitRowsOf(background?.features, rowsById)[0] ?? null;
}

/** The feat row the background grants, or null when it grants none or the row cannot be read. */
export function backgroundOriginFeatRow(
  background: Pick<Background, "origin_feat"> | null | undefined,
  rowsById: ReadonlyMap<string, ClassFeature>,
): ClassFeature | null {
  const id = background?.origin_feat?.feature_id;
  return id ? (rowsById.get(id) ?? null) : null;
}
