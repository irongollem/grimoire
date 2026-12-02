import { computed } from "vue";
import type { ComputedRef, Ref } from "vue";
import type { CasterType } from "@/types/spell.types";
import { castingFor, type SubclassCastingLike } from "@/rules/subclassCasting";
import type { CharacterClass } from "@/types/multiclass.types";
import type { RulesetKey } from "@/types/ruleset.types";
import { getSpellPreparationPolicy, type SpellDefinitionKind } from "@/rules/spellPreparationPolicy";
import { useLevelUpSpellRequirements, type LevelUpSpellRequirementArgs } from "./useLevelUpSpellRequirements";
import { slotChangeSummary, useLevelUpSlotChange } from "./useLevelUpSlotChange";

interface ClassDataRef {
  spell_slots?: number[][] | null;
  spells_known?: number[] | null;
  cantrips_known?: number[] | null;
  caster_type?: CasterType | null;
}

type ClassEntry = CharacterClass;

export function useLevelUpSpellSlots(opts: {
  customClass: ComputedRef<ClassDataRef | null | undefined>;
  systemClass: ComputedRef<ClassDataRef | null | undefined>;
  levelInChosenClass: ComputedRef<number>;
  newClassName: Readonly<Ref<string>>;
  chosenExistingEntry: ComputedRef<ClassEntry | null>;
  ruleset: ComputedRef<RulesetKey>;
  /**
   * The subclass of the class being levelled: the one picked at this very level,
   * else the one already held. The server resolves it the same way
   * (`required_level_up_spell_choices(.., p_subclass_definition_id)`).
   */
  chosenSubclass: ComputedRef<SubclassCastingLike | null | undefined>;
  /**
   * Whether the pinned class definition for this level-up is the official
   * system class or a campaign's custom class. Only "system" may use the
   * 2024 policy tables for the DISPLAY totals. Defaults to "system" to match
   * the server's coalesce(p_definition_kind, 'system').
   */
  definitionKind?: ComputedRef<SpellDefinitionKind>;
  /**
   * What `apply_level_up` will be handed for the class row. The spell and
   * cantrip pick COUNTS are read from the server with these (#1287); the class
   * tables here only supply display totals. The slot change is read with the same arguments.
   */
  requirementArgs: ComputedRef<LevelUpSpellRequirementArgs>;
  /**
   * Whether the class (or its subclass) grants a feature that unlocks a spellbook by this level (`mapsUnlock`). Its spells
   * are the ones written into the book each level, which the server counts; a spellbook has no "known" total to show.
   */
  spellbook?: ComputedRef<boolean>;
}) {
  const {
    customClass, systemClass, levelInChosenClass,
    newClassName, chosenExistingEntry, ruleset,
    chosenSubclass,
  } = opts;
  const definitionKind = opts.definitionKind ?? computed<SpellDefinitionKind>(() => "system");

  const prevLevelInChosenClass = computed(() => Math.max(0, levelInChosenClass.value - 1));
  const chosenClassName = computed(() =>
    chosenExistingEntry.value?.class_name ?? newClassName.value,
  );
  // A class that casts casts from its class; otherwise from the subclass (a third caster).
  const chosenCasting = computed(() =>
    castingFor(customClass.value ?? systemClass.value, chosenSubclass.value),
  );
  // Only a "system" definition may use the 2024 policy tables — a "custom"
  // definition (even one sharing an official class's name) always falls back
  // to its own spells_known/cantrips_known progression. Mirrors
  // required_level_up_spell_choices (migration 20260720000026).
  const revisedPolicy = computed(() =>
    definitionKind.value === "system" ? getSpellPreparationPolicy(chosenClassName.value, ruleset.value) : null,
  );

  function dbSlots(level: number): { level: number; max: number }[] {
    const row = chosenCasting.value?.spellSlots?.[Math.min(level, 20) - 1];
    if (!row) return [];
    return row.map((max, i) => ({ level: i + 1, max })).filter(s => s.max > 0);
  }

  // The chosen class's own table: what it alone can cast (the highest level a spell pick may be). What the CHARACTER
  // gets once other classes add in is the database's answer, below.
  const newSpellSlots = computed(() => dbSlots(levelInChosenClass.value));

  // The multiclass sum, Pact Magic and a subclass's table are worked out by `level_up_spell_slots`, the function that
  // derives every character's slots; this only words the difference. It is information, so Confirm never waits on it.
  const slotChange = useLevelUpSlotChange(opts.requirementArgs);
  const newSpellSlotSummary = computed(() => {
    const change = slotChange.change.value;
    return change ? slotChangeSummary(change) : null;
  });
  const slotChangeError = computed(() => {
    const e = slotChange.error.value;
    if (!e) return "";
    return e instanceof Error ? e.message : "Could not load this level's spell slots.";
  });
  /** Whether the character casts once this level is taken: the class on its own, or through the classes it holds. */
  const canCastSpells = computed(() =>
    newSpellSlots.value.length > 0 || (slotChange.change.value?.after.length ?? 0) > 0);

  // The picks owed come from the function `apply_level_up` enforces with, never from the
  // cached class tables: a data fix to those tables left open tabs disagreeing with the server.
  // Until the server has answered, the counts are 0 and `requirementsReady` is false, so the
  // wizard blocks Confirm instead of reading "not loaded" as "no picks".
  const requirements = useLevelUpSpellRequirements(opts.requirementArgs);
  const spellsKnownGain = requirements.spellCount;
  const cantripsKnownGain = requirements.cantripCount;
  const requirementsReady = requirements.isReady;
  const requirementsError = computed(() => {
    const e = requirements.error.value;
    if (!e) return "";
    return e instanceof Error ? e.message : "Could not load this level's spell picks.";
  });

  /** What the class knows after this level; null for a spellbook, whose book is written to, not capped, and has no such total. */
  const spellsKnownTotal = computed(() => {
    if (opts.spellbook?.value === true) return null;
    const policyTable = revisedPolicy.value?.casterType === "prepared"
      ? revisedPolicy.value.prepared
      : null;
    const table = policyTable ?? chosenCasting.value?.spellsKnown;
    return table?.[levelInChosenClass.value - 1] ?? 0;
  });

  const cantripsKnownTotal = computed(() => {
    const table = revisedPolicy.value?.cantrips
      ?? chosenCasting.value?.cantripsKnown;
    return table?.[levelInChosenClass.value - 1] ?? 0;
  });

  const maxCastableLevel = computed(() => {
    const slots = newSpellSlots.value;
    if (slots.length === 0) return 9;
    return Math.max(...slots.map(s => s.level));
  });

  return {
    chosenCasting,
    prevLevelInChosenClass,
    canCastSpells,
    newSpellSlotSummary,
    slotChangeError,
    spellsKnownGain,
    spellsKnownTotal,
    cantripsKnownGain,
    cantripsKnownTotal,
    requirementsReady,
    requirementsError,
    maxCastableLevel,
  };
}
