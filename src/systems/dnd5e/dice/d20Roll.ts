import { ALL_DICE, formatCounts, keepOne } from "../../../lib/dice/dice.ts";
import type { DieResult, DieSize, RollResult } from "../../../lib/dice/dice.ts";
import { formatBonusDice, scoreBonusDice } from "../../../lib/dice/bonusDice.ts";
import type { RollExtras, RollModeKey, RolledFaces } from "../../../lib/dice/diceRules.ts";
import { modeSuffix, toRollMode } from "./rollMode.ts";

/** 5e advantage and disadvantage change only a lone d20; on any other pool the mode does nothing. */
export function modeTakesEffect(counts: Partial<Record<DieSize, number>>): boolean {
  return (counts[20] ?? 0) === 1;
}

/**
 * Scores faces that were already rolled under the 5e d20 rules (pure). The one
 * copy of these rules: a digital roll and a physical roll typed in by a player
 * both come through here.
 * - A single d20 rolled with advantage / disadvantage has two faces: the higher /
 *   lower is kept and the other marked dropped. The mode does nothing for any
 *   other die, or for several d20s.
 * - Any kept d20 showing 20 is a crit, showing 1 a fumble. With several d20s and
 *   no mode, every d20 counts.
 * - `extras.critFrom` widens the crit range (a Champion's 19): a kept d20 at or above it is a crit. It is only "critical if it
 *   hits"; whether the attack hits is the DM's comparison, and a natural 20 is a crit however high the range starts.
 * - The label gets " (Adv)" / " (Dis)" only where the mode takes effect: a lone d20.
 * - A floor (Reliable Talent) raises a lone d20, kept, below it to the floor, in the
 *   total and in the shown die. Crit and fumble still read the natural die: a
 *   rolled 1 stays a fumble however high the floor lifts it.
 * - Bonus dice are scored apart from the pool, after it, with their sign, so a
 *   bonus d20 is never the roll's d20 and never takes advantage. The pool's
 *   kept d20 stays first in the breakdown.
 * Sizes not in `counts` are ignored, so stray faces cannot inflate a total.
 */
export function scoreRoll(
  counts: Partial<Record<DieSize, number>>,
  modifier: number,
  modeKey: RollModeKey,
  faces: RolledFaces,
  extras: RollExtras = {},
): RollResult {
  // A floor is a single-d20 check's (Reliable Talent); a pool of several d20s has no one natural die to raise.
  const floor = modeTakesEffect(counts) ? (extras.floor ?? null) : null;
  /** A kept d20 raised to the floor; any other die is as rolled. */
  const counted = (sides: DieSize, val: number): number => (sides === 20 && floor !== null && val < floor ? floor : val);
  // The weapon's or the character's wider critical range; a natural 20 always counts, whatever is asked.
  const critFrom = extras.critFrom === undefined ? 20 : Math.min(20, extras.critFrom);
  const mode = toRollMode(modeKey);
  const breakdown: DieResult[] = [];
  let sum = 0;
  let isCrit = false;
  // A natural 20 hits whatever it is rolled against; a lower critical still has to.
  let sureCrit = false;
  let isFumble = false;

  for (const sides of ALL_DICE) {
    const need = counts[sides] ?? 0;
    const values = faces[sides] ?? [];
    if (need === 0) continue;
    if (sides === 20 && need === 1 && mode !== "normal" && values.length === 2) {
      const [kept, dropped] = keepOne(values, mode === "advantage" ? "highest" : "lowest");
      breakdown.push({ val: counted(20, kept.val), dropped: false }, dropped);
      sum += counted(20, kept.val);
      if (kept.val >= critFrom) isCrit = true;
      if (kept.val === 20) sureCrit = true;
      if (kept.val === 1) isFumble = true;
      continue;
    }
    for (const val of values) {
      breakdown.push({ val: counted(sides, val), dropped: false });
      sum += counted(sides, val);
      if (sides === 20 && val >= critFrom) isCrit = true;
      if (sides === 20 && val === 20) sureCrit = true;
      if (sides === 20 && val === 1) isFumble = true;
    }
  }

  const bonus = extras.bonus ?? [];
  const scored = scoreBonusDice(bonus, extras.bonusFaces ?? []);
  const suffix = modeTakesEffect(counts) ? modeSuffix(mode) : "";
  return {
    total: sum + modifier + scored.sum,
    label: formatCounts(counts, modifier) + formatBonusDice(bonus) + suffix,
    modifier,
    breakdown: [...breakdown, ...scored.breakdown],
    isCrit,
    ...(isCrit && !sureCrit ? { critNeedsHit: true as const } : {}),
    isFumble,
  };
}

/** How many faces a pool needs: a lone d20 with advantage or disadvantage takes two. */
export function facesNeeded(sides: DieSize, count: number, mode: RollModeKey): number {
  return sides === 20 && modeTakesEffect({ [sides]: count }) && toRollMode(mode) !== "normal" ? 2 : count;
}

/**
 * Whether a d20 roll's kept die fell on 20, read from its breakdown (the pool's kept d20 comes first). The one thing a 20
 * does beyond a wider critical range: a weapon's "extra damage on a natural 20" waits on it. A floor never raises a die to 20
 * unless the floor is 20, which no rule asks for, so the shown die is the natural one.
 */
export function landedOn20(roll: Pick<RollResult, "breakdown">): boolean {
  const kept = roll.breakdown.find((d) => !d.dropped);
  return kept !== undefined && kept.val === 20;
}
