import type { D20Extras } from "@/rules/d20";
import { standingCheck, type SkillCheckSource } from "@/rules/skillCheck";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import { reasonLabels } from "@/systems/dnd5e/engine/reasons";
import type { AppliedCondition } from "@/types/condition.types";
import type { RulesetKey } from "@/types/ruleset.types";

/** What a Perception check reads off a character: a `PartyMember` satisfies it. */
export interface AwarenessSource extends SkillCheckSource {
  conditions: readonly AppliedCondition[];
  ruleset: RulesetKey;
}

/** The two dice rolled ahead for one check; the second is read only under advantage or disadvantage. */
export interface AwarenessDice {
  d20: number;
  d20Second: number;
}

export interface AwarenessReading {
  total: number;
  /** The die that counts: the first; the lower of the two under disadvantage; the higher under advantage. */
  die: number;
  /** Everything added to the die: the check bonus (features, worn gear and custom rules included) and what the conditions add (2024 Exhaustion, -2 per level). */
  bonus: number;
  /** The mode the character's conditions and features give the check right now. */
  mode: RollMode;
  /** What gives the mode, in words ("Poisoned", "Exhaustion 1", "Keen Senses"). Empty for a straight roll nothing touched. */
  modeReasons: string[];
  /** What adds to the bonus beyond the sheet's own number, in words ("Exhaustion 1 -2"). A flat penalty is here, never among the mode's reasons. */
  bonusReasons: string[];
}

/**
 * A kept Perception roll read the way the character's own sheet rolls Perception, as the
 * character stands at the moment it is used: the check answered whole by the engine (`standingCheck`): the check
 * bonus (Jack of All Trades, worn gear and custom rules included), the mode from conditions, gear and features (Frightened, Poisoned, and 2014
 * Exhaustion, PHB 2014 / SRD 5.2 "Conditions") and the 2024 Exhaustion penalty to every d20 test (SRD 5.2 "Exhaustion").
 * The dice were rolled hours earlier, which is why the conditions are read here and not when they were rolled.
 */
export function readAwareness(member: AwarenessSource, dice: AwarenessDice, creature: D20Extras): AwarenessReading {
  const answer = standingCheck(member, "perception", member.ruleset, { ...creature, conditions: member.conditions });
  if (answer === null) throw new Error("perception is not a skill");
  const die = answer.mode === "disadvantage" ? Math.min(dice.d20, dice.d20Second) : answer.mode === "advantage" ? Math.max(dice.d20, dice.d20Second) : dice.d20;
  return { total: die + answer.modifier, die, bonus: answer.modifier, mode: answer.mode, modeReasons: reasonLabels(answer.reasons.filter((r) => r.effect.kind === "d20_mode"), answer.mode), bonusReasons: reasonLabels(answer.reasons.filter((r) => r.effect.kind !== "d20_mode")) };
}

/** How the total is made, for the hover: "d20 12 + 5", "lower of 12 and 4 (disadvantage: Poisoned) + 5", "d20 12 + 1 (Exhaustion 2 -4)". */
export function explainAwareness(dice: AwarenessDice, reading: AwarenessReading): string {
  const bonus = `${reading.bonus < 0 ? "-" : "+"} ${Math.abs(reading.bonus)}`;
  const extra = reading.bonusReasons.length > 0 ? ` (${reading.bonusReasons.join(", ")})` : "";
  if (reading.mode === "normal") {
    const cancelled = reading.modeReasons.length > 0 ? ` (${reading.modeReasons.join(", ")})` : "";
    return `d20 ${reading.die} ${bonus}${cancelled}${extra}`;
  }
  const pick = reading.mode === "advantage" ? "higher" : "lower";
  return `${pick} of ${dice.d20} and ${dice.d20Second} (${reading.mode}: ${reading.modeReasons.join(", ")}) ${bonus}${extra}`;
}

export interface AwarenessUse {
  name: string;
  member: AwarenessSource;
  /** What the character brings to a d20: its features, worn gear and custom rules. */
  creature: D20Extras;
  /** The dice that were used; null when the character had no roll yet. */
  used: AwarenessDice | null;
}

/**
 * The notice after rolls were used, e.g. `Awareness used: Mira 17, Bram 9 (nat 1)`.
 * A natural 20 or 1 is flagged on the die that counts, not the total (a +9 on a 11 is not
 * a nat 20). Characters without a used roll are left out; null when nobody is left.
 */
export function formatAwarenessUse(uses: readonly AwarenessUse[]): string | null {
  const parts: string[] = [];
  for (const use of uses) {
    if (use.used === null) continue;
    const reading = readAwareness(use.member, use.used, use.creature);
    const notes = [
      reading.die === 20 ? "nat 20" : reading.die === 1 ? "nat 1" : null,
      reading.mode === "normal" ? null : reading.mode,
    ].filter((n) => n !== null);
    parts.push(`${use.name} ${reading.total}${notes.length ? ` (${notes.join(", ")})` : ""}`);
  }
  return parts.length === 0 ? null : `Awareness used: ${parts.join(", ")}`;
}
