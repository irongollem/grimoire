import { composeAbilityScores } from "../systems/dnd5e/engine/compose.ts";
import type { Sourced } from "../systems/dnd5e/engine/effects.types.ts";
import type { EngineSubject } from "../systems/dnd5e/engine/subject.types.ts";
import type { AbilityScores } from "../types/multiclass.types.ts";
import { abilityMod } from "./abilityScore.ts";
import type { PartyMember, SaveKey } from "../types/party.types.ts";

export const ABILITY_KEYS: readonly SaveKey[] = ["str", "dex", "con", "int", "wis", "cha"];

export interface SaveEntry {
  bonus: number;
  proficient: boolean;
}

/** The six scores a roll reads: with no member, a flat ten of each. */
const FLAT_SCORES: AbilityScores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

function scoresOf(member: AbilityScores): AbilityScores {
  return { str: member.str, dex: member.dex, con: member.con, int: member.int, wis: member.wis, cha: member.cha };
}

/**
 * The scores a check or save uses. What `effects` set or raise (an Amulet of Health, a Belt of Giant Strength) is applied to the
 * character's own scores first; then, in a Wild Shape form, the beast's STR, DEX and CON replace the result (a beast's body is its
 * own) while INT, WIS and CHA stay theirs. A form whose stat block is not (yet) known leaves the character's scores alone.
 * An effect with a `when` is answered by `subject` (its toggles, conditions, armour); without one a neutral subject answers (nothing toggled on, no conditions, no armour), so a gated effect does not apply.
 */
export function effectiveAbilityScores(
  member: AbilityScores | null | undefined,
  form: { active: boolean; statBlock: Pick<AbilityScores, "str" | "dex" | "con"> | null | undefined },
  effects: readonly Sourced[] = [],
  subject?: EngineSubject,
  ruleset?: "2014" | "2024",
): AbilityScores {
  if (!member) return FLAT_SCORES;
  const own = scoresOf(member);
  const asked = effects.filter((s) => s.effect.kind === "ability_score");
  const raised = asked.length === 0 ? own : applied(own, asked, subject, ruleset);
  if (!form.active || !form.statBlock) return raised;
  const { str, dex, con } = form.statBlock;
  return { ...raised, str, dex, con };
}

function applied(own: AbilityScores, effects: readonly Sourced[], subject: EngineSubject | undefined, ruleset: "2014" | "2024" | undefined): AbilityScores {
  const base: EngineSubject = subject ?? { level: 1, proficiencyBonus: 2, abilityScores: own, conditions: [], features: [], armor: "none", shield: null, toggles: [], speeds: {}, senses: {}, size: "medium" };
  // The character's edition answers an effect gated on one; with none given, such an effect does not hold.
  const resolved = composeAbilityScores(own, effects, base, ruleset);
  return { str: resolved.str.value, dex: resolved.dex.value, con: resolved.con.value, int: resolved.int.value, wis: resolved.wis.value, cha: resolved.cha.value };
}

/**
 * Saving throw bonus and proficiency for each ability, from the scores in effect: the ability modifier and the proficiency
 * bonus, nothing else. What gear and features add to a save comes from the engine's answer for the roll (`saveRollMode`,
 * with the gear's effects in `D20Creature.items`), once; `savingThrowShown` is the number a sheet displays.
 */
export function savingThrowEntries(
  member: Pick<PartyMember, "saving_throw_proficiencies" | "proficiency_bonus"> | null | undefined,
  scores: AbilityScores,
): Record<string, SaveEntry> | undefined {
  if (!member) return undefined;
  return Object.fromEntries(
    ABILITY_KEYS.map((key) => {
      const proficient = member.saving_throw_proficiencies?.includes(key) ?? false;
      return [key, { bonus: abilityMod(scores[key]) + (proficient ? member.proficiency_bonus : 0), proficient }];
    }),
  );
}

/**
 * The save as a sheet shows it: the entry plus the flat bonus the engine's answer adds (a Ring of Protection, a feature).
 * The roll adds the same answer to the entry, so a sheet that shows this number and rolls `entry.bonus + answer.bonus`
 * agrees with itself; adding the answer to this number again would count it twice.
 */
export function savingThrowShown(entry: SaveEntry, answer: { bonus: number }): number {
  return entry.bonus + answer.bonus;
}
