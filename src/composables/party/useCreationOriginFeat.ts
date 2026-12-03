import { computed, ref, watch, type ComputedRef } from "vue";
import { useRuleset } from "@/composables/rules/useRuleset";
import { useOptionalRules, isRuleEffectivelyEnabled } from "@/composables/rules/useOptionalRules";
import type { AbilityKey, CharacterFormState } from "@/rules/characterCreation";
import type { ChoiceValue } from "@/components/features/choiceValue";
import { armorTrainingOf } from "@/levelup/armorTraining";
import { useLevelUpFeatures } from "@/levelup/useLevelUpFeatures";
import type { PartyMember } from "@/types/party.types";

const STARTING_PROFICIENCY_BONUS = 2;

/**
 * The origin feat's own choices (2024 Skilled's skills, Magic Initiate's spells), asked on the Background step by the
 * same machinery a level-up asks a feat's choices with (`creation: true`: the origin feat comes with the character).
 * The character is a classless level-0 member about to be saved at the scores it will have. Read-only over the form;
 * the save writes the result through `originFeatWrites`.
 */
export function useCreationOriginFeat(input: { f: CharacterFormState; finalScores: ComputedRef<Record<AbilityKey, number>> }) {
  const { f } = input;
  const { ruleset } = useRuleset();
  const { data: campaignRulesData } = useOptionalRules();

  const values = ref<Record<string, ChoiceValue>>({});
  const swapPicks = ref<Record<string, string>>({});
  // Starts closed: the choices card reports true as soon as it mounts with nothing owed.
  const complete = ref(false);

  const member = computed<PartyMember>(() => {
    const { class: _class, subclass: _subclass, ...fields } = f;
    return {
      ...fields,
      id: "",
      level: 0,
      unspent_levels: 0,
      proficiency_bonus: STARTING_PROFICIENCY_BONUS,
      ...input.finalScores.value,
      level_choices: {},
    } as PartyMember;
  });

  const features = useLevelUpFeatures({
    member: () => member.value,
    creation: true,
    ruleset,
    rows: computed(() => []),
    chosenRowId: computed(() => null),
    newClass: computed(() => null),
    pickedSubclass: computed(() => null),
    className: computed(() => ""),
    // The pass that asks the origin feat's choices runs from level 0 to the first.
    classLevel: computed(() => 1),
    nextLevel: computed(() => 1),
    newProfBonus: computed(() => STARTING_PROFICIENCY_BONUS),
    weaponProficiencies: computed(() => []),
    canCastSpells: computed(() => false),
    classHasSpellcasting: computed(() => false),
    armorProficiencies: computed(() => armorTrainingOf([])),
    alternativeFeaturesOn: computed(() => isRuleEffectivelyEnabled(campaignRulesData.value, "alternative_class_features")),
    values,
    swapPicks,
  });

  const featsAllowed = computed(
    () => ruleset.value === "2024" || isRuleEffectivelyEnabled(campaignRulesData.value, "feats_2014"),
  );

  // Answers belong to the feat they were given for: another background asks other questions, and a stale answer
  // would be written against a feat the character does not have.
  const identity = computed(() => [
    ruleset.value,
    typeof f.class_choices.origin_feat_id === "string" ? f.class_choices.origin_feat_id : "",
  ].join("|"));
  watch(identity, () => {
    values.value = {};
    swapPicks.value = {};
  });

  return { ...features, values, swapPicks, complete, featsAllowed };
}
