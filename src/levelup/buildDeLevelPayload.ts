// Pure assembly of everything one de-level writes, shaped for `apply_de_level`.
// A level is taken back from the record it kept (`level_choices[n]`): every pick,
// ability increase, skill and mastery goes back exactly, so nothing is left for
// the player to tidy by hand (#976).

import type { AbilityKey } from "@/rules/characterCreation";
import { classResourcesChanged, type StoredClassResources } from "@/rules/features/characterFeatures";
import { revertAbilityScoreIncreases, revertLevelChoices, type LevelChoiceRecord } from "@/rules/features/levelUpChoices";
import type { CharacterClass } from "@/types/multiclass.types";
import { getMulticlassSpellSlots, type CasterClassEntry } from "@/types/spell.types";
import { reconcileSpellSlotUsage, spellSlotsFromProgression } from "@/rules/spellSlots";
import type { EffectiveCasting } from "@/rules/subclassCasting";
import type { RulesetKey } from "@/types/ruleset.types";
import type { LevelChoiceEntry, PartyMember, SpellSlotEntry } from "@/types/party.types";
import { levelsSpent } from "@/lib/party/classLabel";
import { applyMasteryChanges, applySkillChanges } from "./levelPicks";

const ABILITIES: AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

const NO_RECORD: LevelChoiceRecord = { choices: {}, abilityIncreases: {}, feats: [], swaps: {} };

export interface BuildDeLevelInput {
  member: PartyMember;
  /** The `level_choices` entry of the level being removed. */
  entry: LevelChoiceEntry;
  /** The class row that level was taken in. */
  classRow: CharacterClass;
  characterClasses: CharacterClass[];
  ruleset: RulesetKey;
  /**
   * What a class row casts with (`castingFor` over its pinned definitions).
   * `withSubclass` is false for the row whose subclass this de-level clears, so
   * an Eldritch Knight taken back below its subclass level loses its slots.
   */
  rowCasting: (row: CharacterClass, withSubclass: boolean) => EffectiveCasting | null;
  /** `class_resources` of the lower state, from the projected pools. */
  classResources: StoredClassResources;
}

export interface DeLevelPayload {
  memberUpdate: Record<string, unknown>;
  classOp: Record<string, unknown>;
  spellIds: string[];
}

export function proficiencyBonusAt(level: number): number {
  return 2 + Math.floor((level - 1) / 4);
}

export function buildDeLevelPayload(input: BuildDeLevelInput): DeLevelPayload {
  const { member, entry, classRow, characterClasses } = input;
  const record = entry.record ?? NO_RECORD;
  // The level taken back is the last one spent on a class: its `level_choices` key and the ordinal every level-bound
  // value (proficiency bonus, hit dice, retroactive CON) follows. The character's level is derived and never sent.
  const level = levelsSpent(characterClasses);
  const newTotalLevel = level - 1;
  const newClassLevel = classRow.levels - 1;

  const update: Record<string, unknown> = {
    proficiency_bonus: proficiencyBonusAt(newTotalLevel),
    hit_dice_remaining: Math.min(newTotalLevel, Math.max(0, (member.hit_dice_remaining ?? level) - 1)),
  };

  // Abilities: subtract exactly what the level added (the record holds the capped amounts).
  const scores: Record<AbilityKey, number> = {
    str: member.str, dex: member.dex, con: member.con, int: member.int, wis: member.wis, cha: member.cha,
  };
  const lower = revertAbilityScoreIncreases(scores, record.abilityIncreases);
  for (const ability of ABILITIES) if (lower[ability] !== scores[ability]) update[ability] = lower[ability];

  // HP: take back exactly what the level recorded it added (#1309), never a value recomputed from today's scores.
  const newMaxHp = Math.max(1, member.max_hp - entry.hp_gained);
  update.max_hp = newMaxHp;
  update.current_hp = Math.min(member.current_hp, newMaxHp);

  // Picks, feats, swaps, skills, masteries and the tools a new class gave.
  const choicesTouched =
    Object.keys(record.choices).length > 0 || record.feats.length > 0 || Object.keys(record.swaps).length > 0;
  if (choicesTouched) update.class_choices = revertLevelChoices(member.class_choices, record);
  if (entry.skills && Object.keys(entry.skills).length > 0) {
    update.skill_proficiencies = applySkillChanges(member.skill_proficiencies, entry.skills, "revert");
  }
  if (entry.masteries && (entry.masteries.added.length > 0 || entry.masteries.removed.length > 0)) {
    update.weapon_masteries = applyMasteryChanges(member.weapon_masteries, entry.masteries, "revert");
  }
  // The saving throws a first class gave, and only those: one the character held before stays.
  if (entry.saves && entry.saves.length > 0) {
    update.saving_throw_proficiencies = member.saving_throw_proficiencies.filter((k) => !entry.saves?.includes(k));
  }
  if (entry.new_class_profs && entry.new_class_profs.length > 0) {
    update.tool_proficiencies = member.tool_proficiencies.filter((p) => !entry.new_class_profs?.includes(p));
  }
  // What the level's features gave outright (#994). A new class's tools and a feature's can both be in play.
  const grantedTools = entry.granted_profs?.tools ?? [];
  if (grantedTools.length > 0) {
    const current = (update.tool_proficiencies as string[] | undefined) ?? member.tool_proficiencies;
    update.tool_proficiencies = current.filter((p) => !grantedTools.includes(p));
  }
  const grantedLanguages = entry.granted_profs?.languages ?? [];
  if (grantedLanguages.length > 0) {
    update.languages = member.languages.filter((l) => !grantedLanguages.includes(l));
  }

  if (classResourcesChanged(member.class_resources, input.classResources)) update.class_resources = input.classResources;

  // Spell slots — recompute over the POST-de-level class list, not just the
  // de-leveled class. A Cleric 5 / Wizard 1 removing the Wizard dip must keep
  // the Cleric's slots.
  const clearsSubclass = !!entry.subclass;
  const post = characterClasses
    .map((c) => ({
      levels: c.id === classRow.id ? newClassLevel : c.levels,
      casting: input.rowCasting(c, !(c.id === classRow.id && clearsSubclass)),
      class_name: c.class_name,
    }))
    .filter((c) => c.levels > 0);
  let rawSlots: SpellSlotEntry[] = [];
  if (post.length === 1) {
    // The one class left casts from its class table, or its subclass's.
    const [only] = post;
    rawSlots = spellSlotsFromProgression(only.casting?.spellSlots, only.levels, only.casting?.slotRecovery ?? "long");
  } else if (post.length > 1) {
    const list: CasterClassEntry[] = post.map((c) => ({
      class_name: c.class_name,
      levels: c.levels,
      ...(c.casting?.source === "subclass" ? { category: "third" as const } : {}),
    }));
    rawSlots = getMulticlassSpellSlots(list, input.ruleset);
  }
  // Usage carries over per level AND pool (a pact slot and a spellcasting slot
  // can share a level), clamped to the new max; temporary and feature slots stay.
  update.spell_slots = reconcileSpellSlotUsage(rawSlots.filter((s) => s.max > 0), member.spell_slots);

  const remainingChoices = { ...member.level_choices };
  delete remainingChoices[level];
  update.level_choices = remainingChoices;

  // Spells to remove: learned at this level and not also at an earlier level.
  const learnedHere = [
    ...(entry.spells_learned ?? []),
    ...(entry.cantrips_learned ?? []),
    ...(entry.feature_spells ?? []),
  ];
  const earlier = new Set(
    Object.entries(member.level_choices)
      .filter(([lvl]) => parseInt(lvl, 10) < level)
      .flatMap(([, e]) => [
      ...(e.spells_learned ?? []),
      ...(e.cantrips_learned ?? []),
      ...(e.feature_spells ?? []),
    ]),
  );
  const spellIds = learnedHere.filter((id) => !earlier.has(id));

  // character_classes op. A class that empties is deleted; if it was primary the
  // next one is promoted. Removing the last row leaves the character classless.
  let classOp: Record<string, unknown>;
  if (newClassLevel === 0) {
    const remaining = characterClasses.filter((c) => c.id !== classRow.id);
    classOp =
      remaining.length > 0 && classRow.is_primary
        ? { op: "delete", id: classRow.id, promote_id: remaining[0].id }
        : { op: "delete", id: classRow.id };
  } else {
    classOp = {
      op: "update", id: classRow.id, levels: newClassLevel,
      clear_subclass: !!entry.subclass,
      clear_subclass_variant: !!entry.subclass || !!entry.subclass_variant,
    };
  }

  return { memberUpdate: update, classOp, spellIds };
}
