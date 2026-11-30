import { computed, type Ref } from "vue";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { levelsSpent as levelsSpentOn } from "@/lib/party/classLabel";
import { useAllSystemClasses, useAllCustomClasses } from "@/composables/rules/useCustomClasses";
import { useAllCustomSubclasses } from "@/composables/rules/useCustomSubclasses";
import { useFeaturesByIds } from "@/composables/rules/useFeatures";
import {
  actionsByActivation,
  activeToggles as activeTogglesOf,
  damageRidersFor,
  featureIdsNeeded,
  grantedFeatures,
  resourcePools,
  type GrantedClassInput,
} from "@/rules/features/characterFeatures";
import { backgroundInputOf, classInputsFor, speciesInputOf } from "@/rules/features/classEngine";
import { useBackgroundsByIds } from "@/composables/rules/useBackgrounds";
import { useSpeciesByIds } from "@/composables/rules/useSpecies";
import type { AttackShape } from "@/rules/features/resolve";
import { computeSpellcastingByClass } from "@/rules/spellcastingByClass";
import type { PartyMember } from "@/types/party.types";

/**
 * Everything a character has from its features and feats, as the sheet, the
 * roller and the rest handler need it. Definitions resolve by stored id and the
 * features by `useFeaturesByIds` (no edition filter), so a table that names a
 * feature always finds it.
 */
export function useCharacterFeatures(member: Ref<PartyMember>) {
  const memberId = computed(() => member.value.id);
  const classesQuery = useCharacterClasses(memberId);
  const systemQuery = useAllSystemClasses();
  const customQuery = useAllCustomClasses();
  const subclassQuery = useAllCustomSubclasses();

  // What the character's rules follow: the levels given to classes, not `member.level` (which also counts unspent ones).
  const levelsSpent = computed(() => levelsSpentOn(classesQuery.data.value));

  const classInputs = computed<GrantedClassInput[]>(() =>
    classInputsFor(classesQuery.data.value ?? [], {
      system: systemQuery.data.value ?? [],
      custom: customQuery.data.value ?? [],
      subclasses: subclassQuery.data.value ?? [],
    }),
  );

  // The character's species and subrace grant their trait rows beside the classes' features (#911 wave 3a).
  const { data: speciesById, isLoading: speciesLoading } = useSpeciesByIds(() => [member.value.species_id]);
  const speciesInput = computed(() =>
    speciesInputOf(member.value.species_id ? speciesById.value.get(member.value.species_id) : null, member.value.subrace),
  );

  // ...and so does the background its feature row (#911 wave 3b).
  const { data: backgroundById, isLoading: backgroundLoading } = useBackgroundsByIds(() => [member.value.background_id]);
  const backgroundInput = computed(() =>
    backgroundInputOf(member.value.background_id ? backgroundById.value.get(member.value.background_id) : null),
  );

  const featureIds = computed(() => featureIdsNeeded(classInputs.value, member.value.class_choices, speciesInput.value, backgroundInput.value));
  const featuresQuery = useFeaturesByIds(featureIds);
  const featuresById = computed(() => new Map((featuresQuery.data.value ?? []).map((f) => [f.id, f])));

  const granted = computed(() =>
    grantedFeatures({
      classes: classInputs.value,
      species: speciesInput.value,
      background: backgroundInput.value,
      featuresById: featuresById.value,
      classChoices: member.value.class_choices,
      levelChoices: member.value.level_choices,
      characterLevel: levelsSpent.value,
    }),
  );

  const pools = computed(() =>
    resourcePools(granted.value, {
      proficiencyBonus: member.value.proficiency_bonus,
      abilityScores: {
        str: member.value.str,
        dex: member.value.dex,
        con: member.value.con,
        int: member.value.int,
        wis: member.value.wis,
        cha: member.value.cha,
      },
      characterLevel: levelsSpent.value,
    }),
  );

  // The granting class's spell save DC and attack, for an effect that says "spell" (matched by class name).
  const spellcasting = computed(() =>
    computeSpellcastingByClass(
      member.value,
      classesQuery.data.value ?? [],
      { system: systemQuery.data.value ?? [], custom: customQuery.data.value ?? [], subclasses: subclassQuery.data.value ?? [] },
      member.value.ruleset,
    ),
  );

  const actions = computed(() => actionsByActivation(granted.value, levelsSpent.value));
  const activeToggles = computed(() => activeTogglesOf(member.value.class_choices));

  function riders(attack: AttackShape, slotLevel?: number) {
    return damageRidersFor(granted.value, attack, activeToggles.value, slotLevel);
  }

  const error = computed(
    () =>
      classesQuery.error.value ??
      systemQuery.error.value ??
      customQuery.error.value ??
      subclassQuery.error.value ??
      featuresQuery.error.value ??
      null,
  );
  const isPending = computed(
    () => classesQuery.isPending.value || systemQuery.isPending.value || customQuery.isPending.value ||
      subclassQuery.isPending.value || (featureIds.value.length > 0 && featuresQuery.isPending.value),
  );

  // Pools are derived from definitions, so a derivation is only trustworthy once
  // every class row (and its subclass) resolved to one. Callers that write what
  // they derived (the auto-reconcile) gate on this.
  const complete = computed(() => {
    const rows = classesQuery.data.value;
    if (!rows) return false;
    const resolved = rows.every((cc) => {
      const definitions = cc.class_definition_kind === "custom" ? customQuery.data.value : systemQuery.data.value;
      if (!(definitions ?? []).some((d) => d.id === cc.class_definition_id)) return false;
      if (!cc.subclass_definition_id) return true;
      return (subclassQuery.data.value ?? []).some((d) => d.id === cc.subclass_definition_id);
    });
    const featuresSettled = featureIds.value.length === 0 || (!featuresQuery.isPending.value && !featuresQuery.isError.value);
    return resolved && featuresSettled && !speciesLoading.value && !backgroundLoading.value;
  });

  return { levelsSpent, granted, pools, actions, spellcasting, activeToggles, riders, isPending, complete, error };
}

/**
 * One resolved graph per character: the surface that shows a member calls
 * `useCharacterFeatures` once and hands the result to its children, so the
 * five queries and the feature resolution are not built again per child.
 */
export type CharacterFeatures = ReturnType<typeof useCharacterFeatures>;
