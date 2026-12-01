// The numbers a printed sheet states that the rules work out: speed and hit point maximum. Paper does not change when a condition
// lands, so conditions are never in them (`sheetSpeeds`, `rosterHpMax`); features and worn gear are. Pure and edge-importable.
import type { RulesetKey } from "../types/ruleset.types.ts";
import type { D20Extras } from "./d20.ts";
import { sheetSpeeds, speedLine, type OriginSpeeds, type SpeedLine } from "./fight/creatureSpeed.ts";
import { rosterHpMax } from "./hpMax.ts";

export interface SheetNumbers {
  speed: SpeedLine;
  /** The hit point maximum: the stored hit dice number plus what features and gear add. */
  hpMax: number;
}

/** What a character's printed sheet states, from the character and what it holds and wears. */
export function sheetNumbers(input: {
  member: { speed: number; max_hp: number; origin_grants: { species: OriginSpeeds | null } };
  creature: D20Extras;
  ruleset: RulesetKey;
}): SheetNumbers {
  const { member, creature, ruleset } = input;
  return { speed: speedLine(sheetSpeeds({ member, creature, ruleset })), hpMax: rosterHpMax({ member, creature, ruleset }) };
}
