import type { AbilityKey, AsiMode } from "@/rules/characterCreation";

/** The ability scores a new character is saved with, before any class is chosen. */

const ABILITIES: readonly AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

const ABILITY_NAMES: Record<string, AbilityKey> = {
  strength: "str", dexterity: "dex", constitution: "con",
  intelligence: "int", wisdom: "wis", charisma: "cha",
  str: "str", dex: "dex", con: "con", int: "int", wis: "wis", cha: "cha",
};

type Increases = Record<string, number | string> | null | undefined;

export interface ScoreBonusInput {
  scores: Record<AbilityKey, number>;
  asiMode: AsiMode;
  customAsi: Record<AbilityKey, number>;
  /** Species and subrace `ability_score_increases`, applied in this order. */
  structured: Increases[];
  /** The 2024 background's chosen ability increase (empty when none). */
  background: Partial<Record<AbilityKey, number>>;
}

/**
 * The ability scores a new character ends up with: the typed scores plus species
 * (structured or custom) and background increases, each stopping at 20. The one
 * place this is worked out, so the Done card and the save agree.
 */
export function scoresAfterBonuses(input: ScoreBonusInput): Record<AbilityKey, number> {
  const out = { ...input.scores };
  const add = (key: AbilityKey, by: number) => { out[key] = Math.min(20, out[key] + by); };
  if (input.asiMode === "bonus") {
    for (const asi of input.structured) {
      // Free-text increases ("+2 to two scores of your choice") are set by hand, not applied.
      if (!asi || "description" in asi) continue;
      for (const [name, value] of Object.entries(asi)) {
        const key = ABILITY_NAMES[name.toLowerCase()];
        if (key !== undefined && typeof value === "number") add(key, value);
      }
    }
  } else if (input.asiMode === "custom") {
    // Custom replaces every species increase: the player distributes freely.
    for (const key of ABILITIES) if (input.customAsi[key] > 0) add(key, input.customAsi[key]);
  }
  for (const key of ABILITIES) {
    const by = input.background[key];
    if (by !== undefined) add(key, by);
  }
  return out;
}

/** A classless character's hit points. The level that gives its first class changes them (and records the change). */
export const CLASSLESS_HP = 8;

/**
 * What a new character is saved with before it has a class: its final scores, 8 hit points and its one level held
 * unspent. No class row and no `level_choices` come with it: the level-up that spends the level writes both, so a
 * character made as a Fighter and one who took Fighter later are the same character.
 */
export function classlessStart(input: { scores: Record<AbilityKey, number>; speed: number }) {
  return {
    ...input.scores,
    proficiency_bonus: 2,
    max_hp: CLASSLESS_HP,
    current_hp: CLASSLESS_HP,
    speed: input.speed,
    // The EXTRA on top of the DEX mod (feat or special bonuses), not the total: a fresh character has none.
    initiative_bonus: 0,
    hit_dice_remaining: 1,
    unspent_levels: 1,
  };
}
