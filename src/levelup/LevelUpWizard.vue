<template>
  <div class="space-y-6 max-w-lg mx-auto">
    <!-- Header -->
    <div class="text-center space-y-1">
      <p class="text-label-lg text-primary uppercase">{{ creation ? "Choose your class" : "Level Up" }}</p>
      <h2 class="text-title font-bold text-foreground">
        {{ member.name }}
        <span v-if="!creation && holdsLevel" class="text-muted-foreground">→ Level {{ nextLevel }}</span>
      </h2>
      <p v-if="holdsLevel && !creation" class="text-caption text-muted-foreground">
        Putting a level the character holds into a class.
      </p>
      <p v-if="heldClassesLabel" class="text-body text-muted-foreground italic">{{ heldClassesLabel }}</p>
      <!-- Several levels held: they are spent one after another -->
      <div v-if="holdsLevel && member.unspent_levels > 1" class="flex items-center justify-center gap-1 mt-2 flex-wrap">
        <template v-for="lvl in member.unspent_levels" :key="lvl">
          <span class="text-label px-1.5 py-0.5 rounded"
            :class="lvl === 1 ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'">
            {{ spentBefore + lvl }}
          </span>
          <span v-if="lvl < member.unspent_levels" class="text-muted-foreground/40 text-xs">→</span>
        </template>
        <span class="text-label text-muted-foreground ml-1">({{ member.unspent_levels }} held)</span>
      </div>
    </div>

    <LevelUpNoLevel v-if="!holdsLevel" :member="member" />

    <template v-else>
      <!-- Class picker -->
      <LevelUpClassPicker
        v-model="chosenClassSelector"
        v-model:new-class-name="newClassChoiceKey"
        :existing-class-options="existingClassOptions"
        :new-class-candidates="newClassCandidates"
        :prereq="newClassPrereq"
        :ignore-prereqs="ignoreMulticlassPrereqs"
        :proficiency-grants="newClassProficiencyGrants"
        :is-adding-new-class="isAddingNewClass"
      />

      <!--
        Nothing below can be said until a class is chosen: a character taking
        its first class has none yet, and "no feature data for this class" or
        "loading the hit die" would describe a class nobody picked.
      -->
      <p v-if="!memberClass" class="text-body text-muted-foreground italic" data-testid="pick-class-first">
        Pick a class to see what this level gives.
      </p>

      <!-- Features gained -->
      <LevelUpFeaturesGained
        v-if="memberClass"
        :gained="gained"
        :scaling="scaling"
        :pools="pools"
        :has-class-data="!!(systemClass || customClass)"
        :class-level="levelInChosenClass"
        :class-name="memberClass"
        :cantrips-known-gain="cantripsKnownGain"
        :cantrips-known-total="cantripsKnownTotal"
        :spells-known-gain="spellsKnownGain"
        :spells-known-total="spellsKnownTotal"
        :prof-bonus-bumped="newProfBonus !== member.proficiency_bonus"
        :new-prof-bonus="newProfBonus"
        :spell-slot-summary="newSpellSlotSummary"
      />

      <!-- Hit Points -->
      <LevelUpHitPoints
        v-if="hitDie !== null && hpAverageValue !== null"
        :hit-die="hitDie"
        :con-mod="conMod"
        :hp-mode="hpMode"
        :rolled-hp="rolledHp"
        :hp-average-value="hpAverageValue"
        :hp-gain="hpGain"
        :current-max-hp="member.max_hp"
        :first-class="firstClass"
        :current-hit-dice="currentHitDice"
        :new-hit-dice-count="newHitDiceCount"
        @set-mode="setHpMode"
        @roll="rollHp"
      />
      <p v-else-if="memberClass" class="text-caption text-muted-foreground italic">Loading the class's hit die…</p>

      <!-- The first class's skills -->
      <LevelUpSkillPicker
        v-if="firstClass && skillOwed.count > 0"
        v-model="skillPicks"
        :options="skillOptions"
        :count="skillOwed.count"
        :list-is-any="skillRule?.skills.length === 0"
      />

      <!-- Subclass choice -->
      <LevelUpSubclassPicker
        v-if="needsSubclassChoice"
        v-model:selected-id="subclassDefinitionId"
        :next-level="nextLevel"
        :class-name="memberClass"
        :subclass-options="subclassOptions"
        @update:model-value="subclassInput = $event"
      />

      <!-- What the subclass grants at this level, and the option those grants depend on -->
      <LevelUpSubclassSpells
        v-if="memberClass"
        :variant="subclassVariant || heldVariant || ''"
        :subclass="customSubclass"
        :class-level="levelInChosenClass"
        :ask="variantDue"
        @update:variant="subclassVariant = $event"
      />

      <!-- Everything the new features ask for: ability scores or a feat, invocations, expertise, swaps -->
      <LevelUpChoices
        v-if="memberClass"
        v-model:values="choiceValues"
        v-model:swaps="swapPicks"
        v-model:complete="choicesComplete"
        :due="due"
        :swap-offers="swapOffers"
        :context="optionContext"
        :feats-by-id="featuresById"
        :feats-allowed="featsAllowed"
        :spell-variant-for="spellVariantFor"
      />

      <!-- Spell picker (known casters gaining spells) -->
      <LevelUpSpellPicker
        v-if="spellsKnownGain > 0"
        title="Choose New Spells"
        :is-cantrip="false"
        :needed="spellsKnownGain"
        :search="spellSearch"
        :spells="spellCandidates.spells"
        :selected-ids="selectedSpellIds"
        :already-known-ids="alreadyKnownIds"
        :is-loading="spellsLoading"
        :notice="classFallbackNotice(spellCandidates)"
        @update:search="spellSearch = $event"
        @toggle="toggleSpell"
      />

      <!-- Cantrip picker (known casters gaining cantrips) -->
      <LevelUpSpellPicker
        v-if="cantripsKnownGain > 0"
        title="Choose New Cantrips"
        :is-cantrip="true"
        :needed="cantripsKnownGain"
        :search="cantripSearch"
        :spells="cantripCandidates.spells"
        :selected-ids="selectedCantripIds"
        :already-known-ids="alreadyKnownIds"
        :is-loading="spellsLoading"
        :notice="classFallbackNotice(cantripCandidates)"
        @update:search="cantripSearch = $event"
        @toggle="toggleCantrip"
      />

      <!-- The level-up demands picks the library cannot supply. Confirm can
           never enable here, so say why rather than leave a dead button. -->
      <LevelUpSpellsUnavailable
        v-if="blockedOnEmptySpellLibrary"
        :spells-needed="spellCandidates.available === 0 ? spellsKnownGain : 0"
        :cantrips-needed="cantripCandidates.available === 0 ? cantripsKnownGain : 0"
      />

      <!-- Error -->
      <p v-if="requirementsError" class="text-body text-destructive">{{ requirementsError }}</p>
      <p v-if="slotChangeError" class="text-body text-destructive">{{ slotChangeError }}</p>
      <p v-if="error" class="text-body text-destructive">{{ error }}</p>

      <!-- Confirm / Cancel -->
      <div class="flex gap-3">
        <AppButton v-if="!creation" variant="subtle" size="body" class="flex-1" :to="backRoute ?? '/play/character'" label="Cancel" />
        <AppButton
          variant="primary"
          size="body"
          class="flex-1"
          :disabled="isPending || !canConfirm"
          :label="isPending ? 'Applying…' : `Confirm Level ${nextLevel}`"
          @click="confirm"
        />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { classLabel, levelsSpent } from "@/lib/party/classLabel";
import AppButton from "@/components/common/controls/AppButton.vue";
import LevelUpChoices from "@/components/features/LevelUpChoices.vue";
import type { ChoiceValue } from "@/components/features/choiceValue";
import LevelUpClassPicker from "./LevelUpClassPicker.vue";
import LevelUpNoLevel from "./LevelUpNoLevel.vue";
import LevelUpFeaturesGained from "./LevelUpFeaturesGained.vue";
import LevelUpHitPoints from "./LevelUpHitPoints.vue";
import LevelUpSkillPicker from "./LevelUpSkillPicker.vue";
import LevelUpSubclassPicker from "./LevelUpSubclassPicker.vue";
import LevelUpSubclassSpells from "./LevelUpSubclassSpells.vue";
import { subclassExpandedSpellIds, subclassVariantDue, subclassVariantOptions } from "./subclassSpells";
import LevelUpSpellPicker from "./LevelUpSpellPicker.vue";
import LevelUpSpellsUnavailable from "./LevelUpSpellsUnavailable.vue";
import { useLevelUpConfirm } from "./useLevelUpConfirm";
import { isRuleEffectivelyEnabled } from "@/composables/rules/useOptionalRules";
import { useLevelUpSpellSlots } from "./useLevelUpSpellSlots";
import { spellRequirementArgsFor } from "./useLevelUpSpellRequirements";
import { trimSelection } from "./pickSelection";
import { castingListName } from "@/rules/subclassCasting";
import { useClassScopedReset } from "./useClassScopedReset";
import { useLevelUpClassSelection } from "./useLevelUpClassSelection";
import { useLevelUpHitPoints } from "./useLevelUpHitPoints";
import { mapsUnlock } from "@/rules/features/characterFeatures";
import { useLevelUpFeatures } from "./useLevelUpFeatures";
import { classHasSpellcastingProgression } from "./featureGrants";
import { armorTrainingOf } from "./armorTraining";
import { classSkillRule, skillPicksOwed } from "./firstClass";
import { SKILLS, type SkillKey } from "@/types/party.types";
import { useCharacterSpells } from "@/composables/party/useCharacterSpells";
import { useLevelUpSpellCandidates } from "./useLevelUpSpellCandidates";
import type { PartyMember } from "@/types/party.types";
import { proficiencyBonusAt } from "@/rules/proficiencyBonus";
import { provideCharacterRuleset, useRuleset } from "@/composables/rules/useRuleset";

const props = defineProps<{
  member: PartyMember;
  backRoute?: string;
  /** The first class of a character being created: no level counter, no Cancel, and `done` instead of navigating away. */
  creation?: boolean;
}>();
const emit = defineEmits<{ done: [] }>();
// Level-up is build rules: the character's own edition, not the table's (useRuleset.ts).
provideCharacterRuleset(() => props.member);
const { ruleset } = useRuleset();

const {
  existingClassOptions, chosenClassSelector, newClassChoiceKey, isAddingNewClass, newClassName,
  newClassDefinition, newClassDefinitionId, newClassDefinitionKind, chosenExistingEntry, memberClass,
  levelInChosenClass, exactClassDefinition, customClass, systemClass, subclassDefinitionId, subclassInput, needsSubclassChoice, castingInputsLoaded,
  customSubclass, allCustomSubclasses, campaignCustomSubclasses, newClassCandidates, ignoreMulticlassPrereqs, newClassPrereq,
  newClassProficiencyGrants, classRows, campaignRulesData,
} = useLevelUpClassSelection(() => props.member);

// The header names what the character is now, from its class rows ("Fighter", or "Fighter 4 / Wizard 3").
const heldClassesLabel = computed(() => classLabel(existingClassOptions.value));

// `nextLevel` is the level this pass spends on a class: the levels already in class rows, plus one. It is the
// ordinal the proficiency bonus, hit dice, `level_choices` key and level-bound features follow.
// `levelInChosenClass` is the new level IN THE CLASS BEING LEVELLED — used for
// features, subclass gates, hit die, and class-specific spell/cantrip tables.
// The character's level is not this: spending a held level leaves the character's level where it was.
const spentBefore = computed(() => levelsSpent(existingClassOptions.value));
const nextLevel = computed(() => spentBefore.value + 1);
/** A level is spent only when the character was given one; with none held the wizard has nothing to ask. */
const holdsLevel = computed(() => props.member.unspent_levels > 0);
const newProfBonus = computed(() => proficiencyBonusAt(nextLevel.value));

// ── Hit points + hit dice ──────────────────────────────────────────────────────
const hitDie = computed<number | null>(() => (customClass.value ?? systemClass.value)?.hit_die ?? null);
/** The level opens the character's first class: no class row before it. Wait for the rows, as `undefined` is not "none". */
const firstClass = computed(() => isAddingNewClass.value && existingClassOptions.value.length === 0 && castingInputsLoaded.value);
const subclassHpBonus = computed(() => customSubclass.value?.hp_per_level ?? 0);
const {
  conMod, hpAverageValue, hpMode, rolledHp, setHpMode, rollHp, hpGain,
} = useLevelUpHitPoints({ member: () => props.member, hitDie, subclassHpBonus, firstClass });
// The class's own hit dice: one per level in it, so the level adds one (unspent: a class's dice left are `hit_dice_used` on its row).
const currentHitDice = computed(() => levelInChosenClass.value - 1);
const newHitDiceCount = computed(() => levelInChosenClass.value);

// ── The first class's skills ───────────────────────────────────────────────────
// The rule is the class definition's, read by the definition the level is taken in and never by the class's name.
const skillRule = computed(() => {
  const def = exactClassDefinition.value?.value;
  return def ? classSkillRule(def) : null;
});
const skillOwed = computed(() =>
  skillRule.value ? skillPicksOwed(skillRule.value, props.member.skill_proficiencies) : { options: [], count: 0 });
const skillOptions = computed(() =>
  skillOwed.value.options.map((key) => ({ key, label: SKILLS.find((s) => s.key === key)?.label ?? key })));
const skillPicks = ref<SkillKey[]>([]);

// ── Subclass ───────────────────────────────────────────────────────────────────
/**
 * The option (a Circle of the Land terrain) the character holds; a subclass
 * picked now starts with none, and so does one whose option the author has
 * since renamed or removed, which the step then asks for again.
 */
const heldVariant = computed(() => {
  const held = needsSubclassChoice.value ? null : (chosenExistingEntry.value?.subclass_variant ?? null);
  return held !== null && subclassVariantOptions(customSubclass.value).includes(held) ? held : null;
});
const subclassVariant = ref("");
const variantDue = computed(() => subclassVariantDue(customSubclass.value, heldVariant.value));
/** What the payload sends: the option asked for now, never one the character already holds. */
const variantPicked = computed(() => (variantDue.value && subclassVariant.value ? subclassVariant.value : null));
/** The grants shown are those of the option the character will hold after this level. */
watch(subclassDefinitionId, () => { subclassVariant.value = ""; });
const subclassOptions = computed(() =>
  campaignCustomSubclasses.value
    .filter((subclass) => subclass.class_name === memberClass.value)
    .map((subclass) => ({ id: subclass.id, name: subclass.subclass_name })),
);
/** The subclass picked at this level, so the features it grants are counted from the first level it has. */
const pickedSubclass = computed(() => {
  if (!needsSubclassChoice.value || !subclassDefinitionId.value) return null;
  const found = (allCustomSubclasses.value ?? []).find((s) => s.id === subclassDefinitionId.value);
  return found ? { name: found.subclass_name, features: found.features } : null;
});

// ── Spell slot computation (multiclass-aware) ──────────────────────────────────
const {
  chosenCasting, canCastSpells, newSpellSlotSummary, slotChangeError, spellsKnownGain, spellsKnownTotal,
  cantripsKnownGain, cantripsKnownTotal, requirementsReady, requirementsError, maxCastableLevel,
} = useLevelUpSpellSlots({
  customClass: computed(() => customClass.value ?? null),
  systemClass,
  levelInChosenClass,
  newClassName,
  chosenExistingEntry,
  ruleset,
  // The subclass picked at this level, else the one held: a third caster's slots, known
  // spells and cantrips are its subclass's (the server resolves it the same way).
  chosenSubclass: customSubclass,
  // "system" default matches the server's coalesce(p_definition_kind,
  // 'system') — see spellPreparationPolicy.ts. Only an exactly-pinned
  // definition may claim "custom", so a custom class sharing an official
  // name never borrows the official policy table.
  definitionKind: computed(() => exactClassDefinition.value?.kind ?? "system"),
  // `featuresById` is read lazily, when the total is shown: it comes from the features call below, which needs this one's `canCastSpells`.
  spellbook: computed(() => mapsUnlock(
    [(customClass.value ?? systemClass.value)?.features, customSubclass.value?.features],
    levelInChosenClass.value,
    featuresById.value,
    "spellbook",
  )),
  // The same arguments `apply_level_up` derives from the payload's class op, so the picks owed
  // here are the ones the server holds the level to (#1287).
  requirementArgs: computed(() => spellRequirementArgsFor({
    memberId: props.member.id,
    isAddingNewClass: isAddingNewClass.value,
    className: memberClass.value,
    levelInChosenClass: levelInChosenClass.value,
    newClass: newClassDefinitionId.value && newClassDefinitionKind.value
      ? { kind: newClassDefinitionKind.value, id: newClassDefinitionId.value }
      : null,
    existingRow: chosenExistingEntry.value,
    // A subclass chosen at this level counts already; else the one the row holds.
    subclassBeingChosen: needsSubclassChoice.value && !!subclassInput.value.trim() && !!subclassDefinitionId.value,
    chosenSubclassDefinitionId: subclassDefinitionId.value,
  })),
});

// ── Features, choices and resources (#976) ─────────────────────────────────────
const choiceValues = ref<Record<string, ChoiceValue>>({});
const swapPicks = ref<Record<string, string>>({});
const choicesComplete = ref(true);
const featsAllowed = computed(
  () => ruleset.value === "2024" || isRuleEffectivelyEnabled(campaignRulesData.value, "feats_2014"),
);

// Armor training comes from the first class: multiclassing grants only some of a second class's.
const armorTraining = computed(() => {
  const first = classRows.value.at(0);
  const list = first ? first.armorProficiencies : (customClass.value ?? systemClass.value)?.armor_proficiencies;
  return armorTrainingOf(list === undefined ? [] : list);
});
const weaponProficiencies = computed(() => {
  const list = (customClass.value ?? systemClass.value)?.weapon_proficiencies;
  return list === undefined ? [] : list;
});

const {
  featuresById, isLoading: featuresLoading, gained, scaling, pools, due, swapOffers, optionContext, resolved,
  spellVariantFor, featureGrants, featureSpells, hpMaxRise,
} = useLevelUpFeatures({
  member: () => props.member,
  creation: false,
  ruleset,
  rows: classRows,
  chosenRowId: computed(() => chosenExistingEntry.value?.id ?? null),
  newClass: computed(() =>
    isAddingNewClass.value && newClassDefinition.value
      ? { className: newClassName.value, classFeatures: newClassDefinition.value.value.features, startLevels: levelInChosenClass.value }
      : null,
  ),
  pickedSubclass,
  className: memberClass,
  classLevel: levelInChosenClass,
  nextLevel,
  newProfBonus,
  weaponProficiencies,
  canCastSpells,
  classHasSpellcasting: computed(() =>
    classHasSpellcastingProgression(customClass.value ?? systemClass.value) || chosenCasting.value?.source === "subclass"),
  armorProficiencies: armorTraining,
  alternativeFeaturesOn: computed(() => isRuleEffectivelyEnabled(campaignRulesData.value, "alternative_class_features")),
  values: choiceValues,
  swapPicks,
});

// ── Spell + cantrip candidates ─────────────────────────────────────────────────
// Sourced from the Spellbook's merged library (enabled campaign sources + the
// player's own custom spells). Querying the `spells` table alone — which holds
// only user-authored spells — left both pickers permanently empty (#736).
// A subclass caster learns from its subclass's list ("Wizard" for an Eldritch Knight), not its class name.
const spellListName = computed(() => castingListName(memberClass.value, chosenCasting.value));
const spellSearch = ref("");
const cantripSearch = ref("");
const { spellCandidates, cantripCandidates, isLoading: spellsLoading } =
  useLevelUpSpellCandidates({
    className: spellListName, maxCastableLevel, spellSearch, cantripSearch,
    // A 2014 Warlock patron's expanded list is picked from like the class's own.
    extraSpellIds: computed(() =>
      subclassExpandedSpellIds(customSubclass.value, subclassVariant.value || heldVariant.value)),
  });

// Worded without "campaign" on purpose — a standalone player (#730) has none.
function classFallbackNotice(candidates: { usedClassFallback: boolean }): string | undefined {
  if (!candidates.usedClassFallback) return undefined;
  return `No spell in the available sources lists ${spellListName.value}, so the full list is shown.`;
}

/** A required picker with nothing in it — Confirm can never enable. */
const blockedOnEmptySpellLibrary = computed(() => {
  if (spellsLoading.value) return false;
  if (spellsKnownGain.value > 0 && spellCandidates.value.available === 0) return true;
  return cantripsKnownGain.value > 0 && cantripCandidates.value.available === 0;
});

const { data: characterSpells } = useCharacterSpells(computed(() => props.member.id));
const alreadyKnownIds = computed(() => new Set((characterSpells.value ?? []).map((s) => s.spell_id)));

function togglePick(selected: typeof selectedSpellIds, id: string, limit: number) {
  if (alreadyKnownIds.value.has(id)) return;
  if (selected.value.has(id)) {
    const next = new Set(selected.value);
    next.delete(id);
    selected.value = next;
  } else if (selected.value.size < limit) {
    selected.value = new Set([...selected.value, id]);
  }
}
const selectedSpellIds = ref(new Set<string>());
const selectedCantripIds = ref(new Set<string>());
const toggleSpell = (id: string) => togglePick(selectedSpellIds, id, spellsKnownGain.value);
const toggleCantrip = (id: string) => togglePick(selectedCantripIds, id, cantripsKnownGain.value);
// The counts are the server's and can change under an open wizard (a refused level re-reads them): the picks follow,
// so a step that is no longer shown never holds Confirm shut with a pick nobody can see.
watch([spellsKnownGain, cantripsKnownGain, requirementsReady], ([spells, cantrips, ready]) => {
  if (!ready) return;
  if (selectedSpellIds.value.size > spells) selectedSpellIds.value = trimSelection(selectedSpellIds.value, spells);
  if (selectedCantripIds.value.size > cantrips) selectedCantripIds.value = trimSelection(selectedCantripIds.value, cantrips);
});

// Reset every per-class selection (subclass pin, spell/cantrip picks, feature
// choices) whenever the chosen class changes — otherwise a stale
// subclassDefinitionId from the previous class can travel alongside the new
// class's subclass name, and the server's class-name-mismatch trigger
// (migration 20260720000030) rejects the level-up.
const classIdentityKey = computed(() =>
  isAddingNewClass.value ? `new:${newClassChoiceKey.value}` : `existing:${chosenClassSelector.value}`,
);
useClassScopedReset(classIdentityKey, {
  subclassDefinitionId, subclassInput, subclassVariant, selectedSpellIds, selectedCantripIds, choiceValues, swapPicks, skillPicks,
});

// ── Validation ─────────────────────────────────────────────────────────────────
const canConfirm = computed(() => {
  if (!holdsLevel.value) return false;
  if (!memberClass.value) return false;
  if (isAddingNewClass.value && !newClassName.value) return false;
  if (isAddingNewClass.value && !ignoreMulticlassPrereqs.value && !newClassPrereq.value.ok) return false;
  if (hitDie.value === null) return false;
  // The class rows, definitions and subclasses are still loading: the slots built from them would read a casting subclass as a non-caster.
  if (!castingInputsLoaded.value) return false;
  // The server has not said how many spells and cantrips this level takes: "not loaded" is not "none".
  if (!requirementsReady.value) return false;
  if (!firstClass.value && hpMode.value === "roll" && rolledHp.value === null) return false;
  // The class's skills are owed before its first level is taken.
  if (firstClass.value && skillPicks.value.length !== skillOwed.value.count) return false;
  // The features are still loading: the picks owed are not known yet.
  if (featuresLoading.value) return false;
  if (!choicesComplete.value) return false;
  // With no subclass defined for this class there is nothing to pick; the
  // level-up goes on and the character is asked again next time.
  if (needsSubclassChoice.value && subclassOptions.value.length > 0 && !subclassDefinitionId.value) return false;
  if (variantDue.value && !subclassVariant.value) return false;
  if (selectedSpellIds.value.size !== spellsKnownGain.value) return false;
  if (selectedCantripIds.value.size !== cantripsKnownGain.value) return false;
  return true;
});

// ── Confirm ────────────────────────────────────────────────────────────────────
const { confirm, error, isPending } = useLevelUpConfirm({
  member: props.member,
  backRoute: props.backRoute,
  onDone: props.creation ? () => emit("done") : undefined,
  nextLevel,
  hpGain,
  needsSubclassChoice,
  picks: resolved,
  isAddingNewClass,
  newClassProficiencyGrants,
  memberClass,
  chosenExistingEntry,
  existingClassOptions,
  hpMode,
  rolledHp,
  subclassInput,
  subclassDefinitionId: computed(() => subclassDefinitionId.value || null),
  selectedSpellIds,
  selectedCantripIds,
  newClassName,
  newClassDefinitionId,
  newClassDefinitionKind,
  subclassVariant: variantPicked,
  existingSpellIds: alreadyKnownIds,
  featureGrants,
  featureSpells,
  hpMaxRise,
  firstClass: computed(() => (firstClass.value
    ? { savingThrows: exactClassDefinition.value?.value.saving_throws ?? [], skillPicks: skillPicks.value }
    : null)),
});
</script>
