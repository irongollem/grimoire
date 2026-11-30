import type { AiProvenance } from "@/ai/provenance";
import { supabase } from "@/lib/supabase";
import type { SpeciesTraitDraft } from "@/types/species.types";

/** Who the dedicated feature rows of a species or a background belong to: its own owner, campaign, edition and book. */
export interface FeatureRowScope {
  userId: string;
  campaignId: string | null;
  ruleset: string | null;
  source: string | null;
  aiProvenance: AiProvenance | null | undefined;
}

/**
 * Saves the drafts of a species' traits, or a background's feature, as `class_features` rows of `kind` and returns
 * their ids in order, one list per group. A draft whose id the owner already lists (`ownIds`) is updated in place; any
 * other is a new row, so a draft taken from a library row (whose rows are nobody's to edit) becomes the writer's own
 * copy. Rows the owner listed and no draft keeps are deleted, unless `deferDeletes` is set: the caller then deletes
 * them (`deleteFeatureRows`) once its own row has stopped listing them, so a failed write never leaves a map listing a
 * deleted id. `created` receives the ids of the rows this call inserted, for a caller to take back if its write fails.
 */
export async function saveFeatureRows(
  kind: "species_trait" | "background_feature",
  groups: readonly (readonly SpeciesTraitDraft[])[],
  scope: FeatureRowScope,
  ownIds: ReadonlySet<string>,
  options: { deferDeletes?: boolean; created?: string[] } = {},
): Promise<string[][]> {
  const kept = new Set<string>();
  const result: string[][] = [];
  for (const drafts of groups) {
    const ids: string[] = [];
    for (const draft of drafts) {
      if (draft.id && ownIds.has(draft.id)) {
        const { error } = await supabase
          .from("class_features")
          .update({ name: draft.name, description: draft.description, mechanics: draft.mechanics })
          .eq("id", draft.id);
        if (error) throw error;
        kept.add(draft.id);
        ids.push(draft.id);
        continue;
      }
      const { data, error } = await supabase
        .from("class_features")
        .insert({
          user_id: scope.userId,
          campaign_id: scope.campaignId,
          name: draft.name,
          description: draft.description,
          kind,
          ruleset: scope.ruleset,
          source: scope.source,
          mechanics: draft.mechanics,
          ai_provenance: scope.aiProvenance ?? null,
        })
        .select("id")
        .single();
      if (error) throw error;
      ids.push(data.id as string);
      options.created?.push(data.id as string);
    }
    result.push(ids);
  }
  if (!options.deferDeletes) await deleteFeatureRows([...ownIds].filter((id) => !kept.has(id)));
  return result;
}

/** Deletes feature rows by id. */
export async function deleteFeatureRows(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase.from("class_features").delete().in("id", ids as string[]);
  if (error) throw error;
}

