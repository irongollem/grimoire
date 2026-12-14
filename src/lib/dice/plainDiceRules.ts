import { formatBonusDice, scoreBonusDice } from "./bonusDice.ts";
import { ALL_DICE, formatCounts } from "./dice.ts";
import type { DieResult } from "./dice.ts";
import { NORMAL_ROLL, type DiceRules } from "./diceRules.ts";

/**
 * Dice with no game system's rules on them (#934): every die is summed, no roll
 * options, no criticals or fumbles. A system that adds none of its own (Generic)
 * rolls with these.
 */
export const plainDiceRules: DiceRules = {
  options: [],
  optionAppliesTo: () => false,
  facesNeeded: (_sides, count) => count,
  score(counts, modifier, _mode, faces, extras = {}) {
    const breakdown: DieResult[] = [];
    let sum = 0;
    for (const sides of ALL_DICE) {
      if ((counts[sides] ?? 0) === 0) continue;
      for (const val of faces[sides] ?? []) {
        breakdown.push({ val, dropped: false });
        sum += val;
      }
    }
    const bonus = extras.bonus ?? [];
    const scored = scoreBonusDice(bonus, extras.bonusFaces ?? []);
    return {
      total: sum + modifier + scored.sum,
      label: formatCounts(counts, modifier) + formatBonusDice(bonus),
      modifier,
      breakdown: [...breakdown, ...scored.breakdown],
      isCrit: false,
      isFumble: false,
    };
  },
  combine: () => NORMAL_ROLL,
  tagLabel: (label) => label,
  explain: () => "",
};
