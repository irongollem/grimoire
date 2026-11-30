import type { RollMode } from "../../systems/dnd5e/dice/rollMode.ts";
import type { D20Roll, Sourced } from "../../systems/dnd5e/engine/effects.types.ts";
import { askD20, type D20Answer } from "../../systems/dnd5e/engine/resolve.ts";
import { pickedModes, situational } from "../../systems/dnd5e/engine/situation.ts";
import { abilityMod } from "../abilityScore.ts";
import { d20Subject, flooredDie, type D20Creature } from "../d20.ts";
import { isIncapacitated } from "../conditions.ts";
import { isDodging } from "../fight/stances.ts";
import { speedIsZero } from "../fight/terrain/movementBudget.ts";
import type { AppliedCondition } from "../../types/condition.types.ts";
import type { RulesetKey } from "../../types/ruleset.types.ts";
import type { SaveAbility, SaveStructure } from "../../types/statBlock.types.ts";

/** These conditions make the creature automatically fail Strength and Dexterity saves (SRD). */
export const AUTO_FAIL_STR_DEX_CONDITIONS = new Set<string>(["Paralyzed", "Stunned", "Petrified", "Unconscious"]);

export function autoFailsSave(conditions: readonly AppliedCondition[], ability: SaveAbility): boolean {
  if (ability !== "str" && ability !== "dex") return false;
  return conditions.some((c) => AUTO_FAIL_STR_DEX_CONDITIONS.has(c.name));
}

/**
 * What a save resists, for the effects that say "advantage on saves against being frightened" or "against poison" or "against
 * magic": the conditions a failure imposes, the damage types it deals, and "magic" when the caller says the effect is magical.
 */
export function savesAgainst(save: SaveStructure, magical: boolean | undefined): string[] {
  const types = save.fail.flatMap((part) => (part.type === null ? [] : [part.type]));
  return [...new Set([...save.conditions.map((c) => c.name), ...types, ...(magical === true ? ["magic"] : [])])];
}

export interface SaveRollModeInput {
  /** Who rolls: its conditions, and the features that give it advantage or a bonus where the caller knows them. */
  creature: D20Creature;
  ability: SaveAbility;
  ruleset: RulesetKey;
  /**
   * What the save resists: the conditions a failure imposes, the damage types, "magic". Unstated, an effect that waits on
   * it (advantage against being frightened) is offered rather than applied; stated (even as none), it is known.
   */
  against?: readonly string[];
  /** A concentration save (a Constitution save to keep a spell) or a death save, which the rules name apart from a plain one. */
  kind?: "save" | "concentration" | "death_save";
  dmMode?: RollMode;
  playerMode?: RollMode;
  /** Offers the person accepted from an earlier answer (`withOffers`). */
  accepted?: readonly Sourced[];
}

/**
 * Advantage or disadvantage on a saving throw, the bonus it adds (the 2024 Exhaustion penalty comes out of it), and the
 * reason for each. Every source is one effect to the engine, which composes them once (any advantage with any disadvantage
 * is a straight roll).
 */
export function saveRollMode(input: SaveRollModeInput): D20Answer {
  const { creature, ability, ruleset } = input;
  const kind = input.kind === undefined ? "save" : input.kind;
  const situation: Sourced[] = [];
  // Dodge (PHB 2014 "Dodge", SRD 5.2 "Dodge [Action]"): advantage on Dexterity saves, lost when Incapacitated or when
  // the Speed drops to 0. Not an effect of a condition on the bearer (a stance record, read with the speed), so it is
  // handed in as a fact of the roll.
  if (kind === "save" && ability === "dex" && isDodging(creature.conditions) && !isIncapacitated(creature.conditions) && !speedIsZero(creature.conditions, ruleset)) {
    situation.push(situational("dodging", "Dodging on a Dexterity save", "advantage", { roll: "save", abilities: ["dex"] }));
  }
  situation.push(...pickedModes({ dm: input.dmMode, player: input.playerMode }));
  const test: D20Roll =
    kind === "concentration"
      ? { roll: "concentration" }
      : kind === "death_save"
        ? { roll: "death_save" }
        : { roll: "save", ability, ...(input.against === undefined ? {} : { against: [...input.against] }) };
  return askD20(d20Subject(creature), { ruleset, test, situation, ...(input.accepted === undefined ? {} : { accepted: input.accepted }) });
}

/**
 * Compare a save to its DC. RAW saves have no natural-20 or natural-1 rule
 * (that is attack rolls only), so the numbers alone decide.
 */
export function resolveSave(input: {
  d20: number;
  bonus: number;
  dc: number;
  d20Bonus?: number;
  /** A floor on the natural roll (Reliable Talent's kind): the total uses the die raised to it. */
  floor?: number | null;
  autoFail?: boolean;
}): { total: number; success: boolean } {
  const total = flooredDie(input.d20, input.floor) + input.bonus + (input.d20Bonus ?? 0);
  return { total, success: !input.autoFail && total >= input.dc };
}

const SAVE_ABILITY_NAMES: Record<string, SaveAbility> = {
  str: "str", strength: "str",
  dex: "dex", dexterity: "dex",
  con: "con", constitution: "con",
  int: "int", intelligence: "int",
  wis: "wis", wisdom: "wis",
  cha: "cha", charisma: "cha",
};

/**
 * "Con +5, Wis +3" -> { con: 5, wis: 3 }. Full names and abbreviations in any
 * case, optional space before the sign, "-" or U+2212, and trailing text after
 * a bonus ("Dex +3 (advantage vs. traps)") are all read. Unreadable parts are skipped.
 */
function parseSaveString(s: string): Partial<Record<SaveAbility, number>> {
  const result: Partial<Record<SaveAbility, number>> = {};
  for (const part of s.split(",")) {
    const m = part.trim().match(/^([a-z]+)\s*([+\-\u2212])\s*(\d+)/i);
    if (!m) continue;
    const ability = SAVE_ABILITY_NAMES[m[1].toLowerCase()];
    if (ability) result[ability] = (m[2] === "+" ? 1 : -1) * Number(m[3]);
  }
  return result;
}

/** The save bonus the stat block prints for this ability ("Con +5"), or null when it lists none. */
export function listedSaveBonus(block: { saving_throws?: string }, ability: SaveAbility): number | null {
  if (!block.saving_throws) return null;
  return parseSaveString(block.saving_throws)[ability] ?? null;
}

/** The listed save bonus if the stat block has one, else the ability modifier. */
export function saveBonusFromStatBlock(
  block: { saving_throws?: string; str: number; dex: number; con: number; int: number; wis: number; cha: number },
  ability: SaveAbility,
): number {
  const listed = listedSaveBonus(block, ability);
  return listed ?? abilityMod(block[ability]);
}
