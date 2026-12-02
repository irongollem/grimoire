import { computed, type Ref } from "vue";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { levelsSpent as levelsSpentOn } from "@/lib/party/classLabel";
import { useClassDefinitionsByIds } from "@/composables/rules/useClassDefinitionsByIds";
import { useFeaturesByIds } from "@/composables/rules/useFeatures";
import {
  actionsByActivation,
  activeToggles as activeTogglesOf,
  damageRidersFor,
  featureIdsNeeded,
  grantedFeatures,
  poolContextOf,
  resourcePools,
  type GrantedClassInput,
} from "@/rules/features/characterFeatures";
import { backgroundInputOf, classInputsFor, engineFeaturesOf as engineFeaturesFrom, speciesInputOf } from "@/rules/features/classEngine";
import { useBackgroundsByIds } from "@/composables/rules/useBackgrounds";
import { useSpeciesByIds } from "@/composables/rules/useSpecies";
import type { AttackShape } from "@/rules/features/resolve";
import { computeSpellcastingByClass } from "@/rules/spellcastingByClass";
import { characterScores } from "@/rules/armorClass";
import { useWornGear } from "@/composables/party/useWornGear";
import type { PartyMember } from "@/types/party.types";

/**
 * Everything a character has from its features and feats, as the sheet, the
 * roller and the rest handler need it. Definitions resolve by stored id and the
 * features by `useFeaturesByIds` (no edition filter), so a table that names a
 * feature always finds it.
 */
export function useCharacterFeatures(member: Ref<PartyMember | null>) {
  // A surface that has not found its character yet (a picker resolving it) gets nothing granted, and asks nothing.
  const memberId = computed(() => member.value?.id ?? null);
  const classesQuery = useCharacterClasses(memberId);
  const defs = useClassDefinitionsByIds(() => classesQuery.data.value);

  // What the character's rules follow: the levels given to classes, not `member.level` (which also counts unspent ones).
  const levelsSpent = computed(() => levelsSpentOn(classesQuery.data.value));

  const classInputs = computed<GrantedClassInput[]>(() =>
    classInputsFor(classesQuery.data.value ?? [], defs.definitions.value),
  );

  // The character's species and subrace grant their trait rows beside the classes' features (#911 wave 3a).
  const { data: speciesById, error: speciesError } = useSpeciesByIds(() => [member.value?.species_id]);
  const speciesInput = computed(() =>
    speciesInputOf(member.value?.species_id ? speciesById.value.get(member.value.species_id) : null, member.value?.subrace),
  );

  // ...and so does the background its feature row (#911 wave 3b).
  const { data: backgroundById, error: backgroundError } = useBackgroundsByIds(() => [member.value?.background_id]);
  const backgroundInput = computed(() =>
    backgroundInputOf(member.value?.background_id ? backgroundById.value.get(member.value.background_id) : null),
  );

  const featureIds = computed(() =>
    member.value === null ? [] : featureIdsNeeded(classInputs.value, member.value.class_choices, speciesInput.value, backgroundInput.value),
  );
  const featuresQuery = useFeaturesByIds(featureIds);
  const featuresById = computed(() => new Map((featuresQuery.data.value ?? []).map((f) => [f.id, f])));

  const granted = computed(() =>
    member.value === null
      ? []
      : grantedFeatures({
          classes: classInputs.value,
          species: speciesInput.value,
          background: backgroundInput.value,
          featuresById: featuresById.value,
          classChoices: member.value.class_choices,
          levelChoices: member.value.level_choices,
          characterLevel: levelsSpent.value,
        }),
  );

  // The scores in effect (what the worn gear and held features set or raise): a pool's maximum, a spell save DC and attack read these, never the stored columns.
  const { wornGearFor } = useWornGear();
  const scores = computed(() => (member.value === null ? null : characterScores(member.value, { worn: wornGearFor(member.value.id), features: engineFeaturesFrom(granted.value) })));

  const pools = computed(() =>
    member.value === null || scores.value === null ? [] : resourcePools(granted.value, poolContextOf(member.value, scores.value, levelsSpent.value)),
  );

  // The granting class's spell save DC and attack, for an effect that says "spell" (matched by class name).
  const spellcasting = computed(() =>
    member.value === null || scores.value === null
      ? []
      : computeSpellcastingByClass({ ...scores.value, proficiency_bonus: member.value.proficiency_bonus }, classesQuery.data.value ?? [], defs.definitions.value, member.value.ruleset),
  );

  const actions = computed(() => actionsByActivation(granted.value, levelsSpent.value));
  const activeToggles = computed(() => member.value === null ? new Set<string>() : activeTogglesOf(member.value.class_choices));

  function riders(attack: AttackShape, slotLevel?: number) {
    return damageRidersFor(granted.value, attack, activeToggles.value, slotLevel);
  }

  const error = computed(
    () =>
      classesQuery.error.value ??
      defs.error.value ??
      featuresQuery.error.value ??
      // A failed species or background read must not read as "no traits": the panel shows the error instead.
      speciesError.value ??
      backgroundError.value ??
      null,
  );
  const isPending = computed(
    () => classesQuery.isPending.value || defs.isPending.value || (featureIds.value.length > 0 && featuresQuery.isPending.value),
  );

  return { levelsSpent, granted, pools, actions, spellcasting, activeToggles, riders, isPending, error };
}

/**
 * One resolved graph per character: the surface that shows a member calls
 * `useCharacterFeatures` once and hands the result to its children, so the
 * five queries and the feature resolution are not built again per child.
 */
export type CharacterFeatures = ReturnType<typeof useCharacterFeatures>;
