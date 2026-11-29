// What the browser still sends with a de-level: the two caches only it can derive from the rules engine (#1306).
// The database undoes the top level from its `level_choices` record (`apply_de_level`: HP, scores, picks, feats,
// skills, proficiencies, spells, the class row); the spell slots and class resource pools the character has once
// the level is gone are rebuilt from class definitions here and passed as `p_caches`.

import { classResourcesChanged, type StoredClassResources } from "@/rules/features/characterFeatures";
import type { CharacterClass } from "@/types/multiclass.types";
import { getMulticlassSpellSlots, type CasterClassEntry } from "@/types/spell.types";
import { reconcileSpellSlotUsage, spellSlotsFromProgression } from "@/rules/spellSlots";
import type { EffectiveCasting } from "@/rules/subclassCasting";
import type { RulesetKey } from "@/types/ruleset.types";
import type { LevelChoiceEntry, PartyMember, SpellSlotEntry } from "@/types/party.types";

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

/** The `p_caches` argument of `apply_de_level`. `class_resources` is left out when the pools do not change. */
export interface DeLevelCaches {
  spell_slots: SpellSlotEntry[];
  class_resources?: StoredClassResources;
}

export function proficiencyBonusAt(level: number): number {
  return 2 + Math.floor((level - 1) / 4);
}

export function buildDeLevelCaches(input: BuildDeLevelInput): DeLevelCaches {
  const { member, entry, classRow, characterClasses } = input;
  const newClassLevel = classRow.levels - 1;
  const caches: DeLevelCaches = { spell_slots: [] };
  if (classResourcesChanged(member.class_resources, input.classResources)) caches.class_resources = input.classResources;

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
  caches.spell_slots = reconcileSpellSlotUsage(rawSlots.filter((s) => s.max > 0), member.spell_slots);

  return caches;
}
