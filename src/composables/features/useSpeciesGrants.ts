import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useFeaturesByIds } from "@/composables/rules/useFeatures";
import { useSpeciesByIds } from "@/composables/rules/useSpecies";
import { featureIdsNeeded, grantedFeatures, type GrantedFeature } from "@/rules/features/characterFeatures";
import { engineFeaturesOf, speciesInputOf } from "@/rules/features/classEngine";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import { speciesTraitIds, traitRowsOf } from "@/rules/speciesTraits";
import type { Species } from "@/types/species.types";

/**
 * What a species (and the subrace chosen) grants, as the engine reads it (#911 wave 3a): its trait rows, each with its
 * `mechanics`. Empty until the rows have loaded, so a carry capacity or a sense is never judged on a half answer.
 */
export function useSpeciesGrants(
  species: MaybeRefOrGetter<Species | null | undefined>,
  subrace: MaybeRefOrGetter<string | null | undefined>,
) {
  const input = computed(() => speciesInputOf(toValue(species), toValue(subrace)));
  const ids = computed(() => featureIdsNeeded([], {}, input.value));
  const featuresQuery = useFeaturesByIds(ids);
  const granted = computed<GrantedFeature[]>(() =>
    input.value === null
      ? []
      : grantedFeatures({
          classes: [],
          species: input.value,
          featuresById: new Map((featuresQuery.data.value ?? []).map((f) => [f.id, f])),
          classChoices: {},
          levelChoices: {},
          characterLevel: 1,
        }),
  );
  const features = computed(() => engineFeaturesOf(granted.value));
  return { granted, features, isPending: computed(() => ids.value.length > 0 && featuresQuery.isPending.value) };
}

/** {@link useSpeciesGrants} for a character: its species is resolved by id, whatever edition the table plays. */
export function useMemberSpeciesGrants(member: MaybeRefOrGetter<{ species_id: string | null; subrace: string | null } | null | undefined>) {
  const { data: speciesById } = useSpeciesByIds(() => [toValue(member)?.species_id]);
  const species = computed(() => {
    const id = toValue(member)?.species_id;
    return id ? (speciesById.value.get(id) ?? null) : null;
  });
  return { species, ...useSpeciesGrants(species, () => toValue(member)?.subrace) };
}

/**
 * The trait rows of species, for the screens that show them: one read of every row any of the species lists. Rows are
 * read by id with no edition filter, as a character's own are; use `rowsOf` for a species' own list.
 */
export function useSpeciesTraits(species: MaybeRefOrGetter<readonly Pick<Species, "features" | "subraces">[]>) {
  const ids = computed(() => [...new Set(toValue(species).flatMap((s) => speciesTraitIds(s)))]);
  const query = useFeaturesByIds(ids);
  const rowsById = computed(() => new Map((query.data.value ?? []).map((f) => [f.id, f])));
  return {
    rowsById,
    rowsOf: (map: Species["features"] | null | undefined) => traitRowsOf(map, rowsById.value),
    isPending: computed(() => ids.value.length > 0 && query.isPending.value),
    /** The read failed. `isPending` is false then too, so a caller that must not act on a half answer checks both. */
    isError: query.isError,
  };
}

/**
 * The species features of several characters from one read, for a roster: a function from a member to the features its
 * species and subrace grant, empty until they have loaded.
 */
export function useMembersSpeciesFeatures(members: MaybeRefOrGetter<readonly { species_id: string | null; subrace: string | null }[]>) {
  const { data: speciesById } = useSpeciesByIds(() => toValue(members).map((m) => m.species_id));
  const inputOf = (member: { species_id: string | null; subrace: string | null }) =>
    speciesInputOf(member.species_id ? speciesById.value.get(member.species_id) : null, member.subrace);
  const ids = computed(() => [...new Set(toValue(members).flatMap((m) => featureIdsNeeded([], {}, inputOf(m))))]);
  const query = useFeaturesByIds(ids);
  return computed(() => {
    const featuresById = new Map((query.data.value ?? []).map((f) => [f.id, f]));
    return (member: { species_id: string | null; subrace: string | null }): EngineFeature[] =>
      engineFeaturesOf(
        grantedFeatures({ classes: [], species: inputOf(member), featuresById, classChoices: {}, levelChoices: {}, characterLevel: 1 }),
      );
  });
}
