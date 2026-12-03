import { computed, type ComputedRef, type Ref } from "vue";
import { useAllFeatures, useFeaturesByIds, useOptionSetRows } from "@/composables/rules/useFeatures";
import { useSwapCandidates } from "@/composables/rules/useSwapCandidates";
import { useMetamagicOptions } from "@/composables/party/useMetamagic";
import { useWildShapeCandidates } from "@/composables/monsters/useWildShapeCandidates";
import { wildShapeRulesFor } from "@/rules/wildshape";
import { engineFeaturesOf, wildShapeRowsOf } from "@/rules/features/classEngine";
import { characterHpMax } from "@/rules/hpMax";
import type { AbilityKey } from "@/rules/characterCreation";
import {
  chosenFeatAbility,
  featIdsOf,
  featureIdsNeeded,
  grantedFeatures,
  resourcePools,
  storedPicks,
  swapsOf,
  type GrantedFeature,
} from "@/rules/features/characterFeatures";
import {
  applyAbilityScoreIncreases,
  choicesDue,
  swapsOffered,
  type DueChoice,
  type OptionContext,
  type SwapOffer,
} from "@/rules/features/levelUpChoices";
import { isFightingStyleChoice } from "@/rules/features/fightingStyle";
import type { PrerequisiteCharacter } from "@/rules/features/prerequisites";
import { dueKey, entryTakesFeat, type ChoiceValue } from "@/components/features/choiceValue";
import type { ClassFeature } from "@/types/feature.types";
import type { PartyMember } from "@/types/party.types";
import type { RulesetKey } from "@/types/ruleset.types";
import { MASTERY_CHOICE_KEY, resolveLevelPicks, type ResolvedPicks } from "./levelPicks";
import {
  featsTakenNow,
  gainedAtLevel,
  poolChanges,
  projectClasses,
  projectWildShapeRows,
  scalingChanges,
  type ClassRowInfo,
  type FeatureMap,
} from "./levelUpProjection";
import { useMasteryWeapons } from "./useMasteryWeapons";
import { useSpellIndex } from "@/composables/spells/useSpellIndex";
import type { FeatureSpellInput } from "./featureGrants";
import type { FeatureGrants } from "@/rules/features/mechanics.types";

/**
 * The fixed spells this level writes itself: the feats' only. A class or subclass feature's fixed spells
 * come from the server's sync (`private.owed_feature_spells`), which also honours the grant's `level`;
 * writing them here too would put a second copy on the sheet.
 */
export function fixedFeatSpells(
  granted: readonly GrantedFeature[],
  featAbility: (featureId: string) => AbilityKey | undefined,
): NonNullable<FeatureSpellInput["fixed"]> {
  return granted
    .flatMap((g) => g.grant.kind === "feat" ? [{
      featureName: g.feature.name,
      sourceType: "feat" as const,
      spells: g.mechanics.grants?.spells ?? [],
      featAbilityChoice: g.grant.via === "level" ? featAbility(g.feature.id) : undefined,
    }] : []);
}

export interface LevelUpFeaturesInput {
  member: () => PartyMember;
  /**
   * True for character creation, false for a level-up. The origin feat comes with the character, not with a class
   * level: creation applies it whether or not a class is picked, so no level-up grants it, not even the one that
   * spends a classless character's first level.
   */
  creation: boolean;
  ruleset: Ref<RulesetKey>;
  rows: ComputedRef<ClassRowInfo[]>;
  chosenRowId: ComputedRef<string | null>;
  newClass: ComputedRef<{ className: string; classFeatures: FeatureMap | null; startLevels: number } | null>;
  pickedSubclass: ComputedRef<{ name: string; features: FeatureMap | null } | null>;
  className: ComputedRef<string>;
  /** The level in the class being taken, after this level-up. */
  classLevel: ComputedRef<number>;
  /** The spent ordinal after this pass (levels spent on classes, plus one): the level every level-bound feature value follows. */
  nextLevel: ComputedRef<number>;
  newProfBonus: ComputedRef<number>;
  /** The chosen class's weapon proficiencies, for Weapon Mastery. */
  weaponProficiencies: ComputedRef<string[]>;
  canCastSpells: ComputedRef<boolean>;
  /** Whether the class being levelled has a spellcasting progression; decides how a feature's spell pick is stored. */
  classHasSpellcasting: ComputedRef<boolean>;
  armorProficiencies: ComputedRef<PrerequisiteCharacter["armorProficiencies"]>;
  alternativeFeaturesOn: ComputedRef<boolean>;
  values: Ref<Record<string, ChoiceValue>>;
  /** Replaced conceptual key -> replacement feature id, for the swaps taken. */
  swapPicks: Ref<Record<string, string>>;
}

function scoresOf(m: PartyMember): Record<AbilityKey, number> {
  return { str: m.str, dex: m.dex, con: m.con, int: m.int, wis: m.wis, cha: m.cha };
}

const emptyFeatures: ClassFeature[] = [];

/**
 * Everything the level-up wizard needs to know about features: what is gained,
 * what is owed, what the picks add up to, and the resource maxima once they land
 * (#976). The state after the level is the sheet's own `grantedFeatures` run on
 * the class rows with the chosen class one level higher.
 */
export function useLevelUpFeatures(input: LevelUpFeaturesInput) {
  const { data: allFeatures } = useAllFeatures();
  const swapCandidateRows = useSwapCandidates();
  const { options: metamagic } = useMetamagicOptions();
  const { weapons: masteryWeapons, idByName, nameById } = useMasteryWeapons(input.weaponProficiencies);

  const projection = computed(() =>
    projectClasses({
      rows: input.rows.value,
      chosenRowId: input.chosenRowId.value,
      newClass: input.newClass.value,
      pickedSubclass: input.pickedSubclass.value,
    }),
  );

  // What the character already holds, with Weapon Mastery shown by weapon name so
  // `existing` and the options speak the same language.
  const baseChoices = computed<Record<string, unknown>>(() => input.member().class_choices);
  const choicesForDue = computed<Record<string, unknown>>(() => ({
    ...baseChoices.value,
    [MASTERY_CHOICE_KEY]: input.member().weapon_masteries.map((id) => nameById.value.get(id) ?? id),
  }));

  const idsNeeded = computed(() =>
    featureIdsNeeded(projection.value.after, {
      ...baseChoices.value,
      feature_swaps: { ...swapsOf(baseChoices.value), ...input.swapPicks.value },
    }),
  );
  const { data: fetched, isPending: featuresPending } = useFeaturesByIds(idsNeeded);
  const featuresById = computed(
    () => new Map([...(allFeatures.value ?? emptyFeatures), ...(fetched.value ?? emptyFeatures)].map((f) => [f.id, f])),
  );

  function grantedWith(classChoices: Record<string, unknown>, pickedFeats: string[]): GrantedFeature[] {
    const m = input.member();
    const level = input.nextLevel.value;
    return grantedFeatures({
      classes: projection.value.after,
      featuresById: featuresById.value,
      classChoices,
      // A feat's own choice is asked the level the feat is taken, which the sheet reads from this entry.
      levelChoices: { ...m.level_choices, [String(level)]: { record: { feats: pickedFeats } } },
      characterLevel: level,
    });
  }

  const dueInput = (granted: GrantedFeature[], classChoices: Record<string, unknown>) => ({
    granted,
    className: input.className.value,
    fromLevel: input.classLevel.value - 1,
    toLevel: input.classLevel.value,
    characterLevelAfter: input.nextLevel.value,
    classChoices,
  });

  // Before any pick or swap: what a swap could replace.
  const grantedPlain = computed(() => grantedWith(baseChoices.value, []));

  const withSwaps = computed<Record<string, unknown>>(() => ({
    ...choicesForDue.value,
    feature_swaps: { ...swapsOf(baseChoices.value), ...input.swapPicks.value },
  }));

  // Two passes: the first finds the feats the player has picked, the second asks
  // those feats' own choices (2024 Skilled) on top.
  const firstDue = computed(() => choicesDue(dueInput(grantedWith(withSwaps.value, []), withSwaps.value)));
  const pickedFeats = computed(() => {
    const ids: string[] = [];
    for (const due of firstDue.value) {
      const value = input.values.value[dueKey(due)];
      if (value !== undefined && entryTakesFeat(due, value)) ids.push(...value.picks);
    }
    return ids;
  });
  const stateChoices = computed<Record<string, unknown>>(() => ({
    ...withSwaps.value,
    feats: [...featIdsOf(baseChoices.value), ...pickedFeats.value],
  }));
  const grantedAfter = computed(() => grantedWith(stateChoices.value, pickedFeats.value));
  const due = computed<DueChoice[]>(() => choicesDue(dueInput(grantedAfter.value, withSwaps.value)));

  const swapOffers = computed<SwapOffer[]>(() => {
    return swapsOffered({
      candidates: swapCandidateRows.value,
      granted: grantedPlain.value,
      className: input.className.value,
      fromLevel: input.classLevel.value - 1,
      toLevel: input.classLevel.value,
      classChoices: baseChoices.value,
      optionalRuleOn: input.alternativeFeaturesOn.value,
      ruleset: input.ruleset.value,
    });
  });

  const needsForms = computed(() =>
    due.value.some((d) => d.choice.pick.kind === "option" && d.choice.pick.set === "wild_shape_form"),
  );
  const wildRules = computed(() =>
    wildShapeRulesFor(
      input.member(),
      wildShapeRowsOf(
        projectWildShapeRows({
          rows: input.rows.value,
          chosenRowId: input.chosenRowId.value,
          newClass: input.newClass.value,
          pickedSubclass: input.pickedSubclass.value,
        }),
        grantedAfter.value,
      ),
      input.ruleset.value,
    ),
  );
  const { data: forms } = useWildShapeCandidates(
    () => wildRules.value,
    () => ({ enabled: needsForms.value }),
  );

  const needsInfusions = computed(() =>
    due.value.some((d) => d.choice.pick.kind === "option" && d.choice.pick.set === "artificer_infusion"),
  );
  const { data: infusionRows } = useOptionSetRows("artificer_infusion", { enabled: () => needsInfusions.value });

  // The spell index is only worth fetching once a spell pick is owed.
  const needsSpells = computed(() => due.value.some((d) => d.choice.pick.kind === "spell"));
  const { data: spellIndex } = useSpellIndex(() => ({ enabled: needsSpells.value }));

  /**
   * The variant that narrows an entry's spell lists: only the character's origin feat
   * has one ("Wizard" for Magic Initiate (Wizard)), kept in `class_choices` beside its id.
   */
  function spellVariantFor(entry: Pick<DueChoice, "featureId">): string | null {
    const choices = baseChoices.value;
    const isOrigin = typeof choices.origin_feat_id === "string" && choices.origin_feat_id === entry.featureId;
    return isOrigin && typeof choices.origin_feat_variant === "string" ? choices.origin_feat_variant : null;
  }

  const optionContext = computed<Omit<OptionContext, "existing">>(() => {
    const m = input.member();
    return {
      ruleset: input.ruleset.value,
      className: input.className.value,
      classLevel: input.classLevel.value,
      characterLevel: input.nextLevel.value,
      abilityScores: scoresOf(m),
      skills: m.skill_proficiencies,
      canCastSpells: input.canCastSpells.value,
      armorProficiencies: input.armorProficiencies.value,
      hasFightingStyleFeature: grantedAfter.value.some(
        (g) => g.mechanics.choices?.some(isFightingStyleChoice) === true,
      ),
      takenFeatIds: featIdsOf(baseChoices.value),
      feats: allFeatures.value ?? emptyFeatures,
      metamagic: metamagic.value,
      wildShapeForms: forms.value.map((f) => ({ id: f.id, name: f.name })),
      masteryWeapons: masteryWeapons.value.map((w) => ({ name: w.name })),
      infusions: infusionRows.value === undefined ? [] : infusionRows.value.map((r) => ({ id: r.feature.id, name: r.feature.name, min_level: r.min_level })),
      spells: spellIndex.value === undefined ? [] : spellIndex.value,
      // Per entry, so it is set where the entry is drawn (`spellVariantFor`).
      spellListVariant: null,
      // A Warlock takes the boon and the invocations that need it at the same level; the picker overrides this with that pick.
      pactBoon: storedPicks(baseChoices.value, "pact_boon")[0] ?? null,
    };
  });

  const resolved = computed<ResolvedPicks>(() =>
    resolveLevelPicks({
      due: due.value,
      values: input.values.value,
      swaps: input.swapPicks.value,
      scores: scoresOf(input.member()),
      skills: input.member().skill_proficiencies,
      featsById: featuresById.value,
      masteryIdByName: idByName.value,
    }),
  );

  const gained = computed(() => gainedAtLevel(grantedAfter.value, input.className.value, input.classLevel.value));
  // Features that come into force at this level: the class and subclass ones gained, and the feats taken.
  const grantedNow = computed(() => [
    ...gained.value,
    ...featsTakenNow(grantedAfter.value, { creation: input.creation, pickedFeatIds: pickedFeats.value }),
  ]);
  const featureGrants = computed<(FeatureGrants | undefined)[]>(() => grantedNow.value.map((g) => g.mechanics.grants));
  const featureSpells = computed<Omit<FeatureSpellInput, "existingSpellIds">>(() => ({
    fixed: fixedFeatSpells(grantedNow.value, (featureId) => chosenFeatAbility(resolved.value.record, featureId) ?? undefined),
    due: due.value,
    values: input.values.value,
    isFeat: (id) => featuresById.value.get(id)?.kind === "feat",
    featAbility: (featureId) => chosenFeatAbility(resolved.value.record, featureId) ?? undefined,
    classHasSpellcasting: input.classHasSpellcasting.value,
  }));

  const scoresAfter = computed(() => applyAbilityScoreIncreases(scoresOf(input.member()), resolved.value.record.abilityIncreases));

  const grantedBefore = computed(() => {
    const m = input.member();
    return grantedFeatures({
      classes: projection.value.before,
      featuresById: featuresById.value,
      classChoices: m.class_choices,
      levelChoices: m.level_choices,
      characterLevel: input.nextLevel.value - 1,
    });
  });
  const poolsBefore = computed(() => {
    const m = input.member();
    return resourcePools(grantedBefore.value, {
      proficiencyBonus: m.proficiency_bonus,
      abilityScores: scoresOf(m),
      characterLevel: input.nextLevel.value - 1,
    });
  });
  const poolsAfter = computed(() =>
    resourcePools(grantedAfter.value, {
      proficiencyBonus: input.newProfBonus.value,
      abilityScores: scoresAfter.value,
      characterLevel: input.nextLevel.value,
    }),
  );

  // What the features raise the hit point maximum by besides the hit dice gain (Tough's 2 per level, Dwarven Toughness's 1): the level
  // raises current hit points by the same amount, as it does by the gain. Composed before and after on the stored number, conditions left out.
  const hpMaxRise = computed(() => {
    const m = input.member();
    const at = (granted: GrantedFeature[], level: number, proficiencyBonus: number, abilityScores: Record<AbilityKey, number>) =>
      characterHpMax({ member: { max_hp: m.max_hp }, creature: { conditions: [], features: engineFeaturesOf(granted), level, proficiencyBonus, abilityScores }, ruleset: m.ruleset }).max;
    const before = at(grantedBefore.value, input.nextLevel.value - 1, m.proficiency_bonus, scoresOf(m));
    return at(grantedAfter.value, input.nextLevel.value, input.newProfBonus.value, scoresAfter.value) - before;
  });

  const scaling = computed(() => scalingChanges(grantedBefore.value, grantedAfter.value));
  const pools = computed(() => poolChanges(poolsBefore.value, poolsAfter.value));

  return {
    projection,
    featuresById,
    // A disabled query (no ids to fetch) stays pending forever in TanStack v5.
    isLoading: computed(() => idsNeeded.value.length > 0 && featuresPending.value),
    gained,
    scaling,
    pools,
    due,
    swapOffers,
    optionContext,
    spellVariantFor,
    featureGrants,
    featureSpells,
    resolved,
    hpMaxRise,
    masteryWeapons,
  };
}
