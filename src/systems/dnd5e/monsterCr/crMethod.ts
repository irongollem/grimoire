/**
 * Estimate a monster's challenge rating from four numbers (#1449, the Monster CR advisor).
 *
 * The method is the published 5e one: a creature has a defensive CR (from hit points, nudged by armor class) and an
 * offensive CR (from damage per round, nudged by attack bonus or save DC), and its challenge rating is the average of
 * the two. The numbers are game mechanics (`crTable.ts`); the wording on the card is ours.
 *
 * Conventions this module fixes, because the published text leaves them open:
 * - A "step" is one row of the table, including 0 to 1/8 to 1/4 to 1/2 to 1: the table has one row per rating, so
 *   "raise by one" means the next row, not the next whole number.
 * - Every two points of difference from the table is one step, truncated toward zero (a difference of -3 is one step
 *   down, not two). The difference is measured against the row the hit points (or damage) chose, once; it never iterates.
 * - The two ratings are averaged by value and the result goes to the nearest row; an exact tie goes UP (1/4 with 1/2
 *   is 0.375, which is 1/2; 3 with 4 is 3.5, which is 4).
 * - Above the table's end (850 hit points, 320 damage, a step past CR 30) the rating stops at 30 and `offTable` is set.
 *
 * It is an ESTIMATE. Traits the four numbers cannot carry (resistances, regeneration, legendary actions, auras) are not
 * counted, so real monsters often come out one rating higher than this says.
 */
import { crToXp } from "@/types/encounter.types";
import { CR_TABLE, type CrRow } from "./crTable";

const LAST_ROW = CR_TABLE.length - 1;

export interface CrInput {
  hp: number;
  ac: number;
  /** Average damage in a round, every attack of the turn landing. Whole numbers below it are dropped. */
  damagePerRound: number;
  /** The main attack's bonus. Wins over `saveDc` if both are given. */
  attackBonus?: number;
  /** The main save-forcing effect's DC. Used when there is no attack bonus. */
  saveDc?: number;
}

export interface CrStep {
  cr: string;
  value: number;
  /** Index into `CR_TABLE`. */
  row: number;
}

export interface DefensiveWorking extends CrStep {
  /** The row the hit points fall in. */
  hpBand: CrStep;
  tableAc: number;
  acDiff: number;
  /** Signed steps from the hit point row. */
  steps: number;
}

export interface OffensiveWorking extends CrStep {
  /** The row the damage per round falls in. */
  damageBand: CrStep;
  kind: "attack" | "save" | "none";
  /** The table's attack bonus or save DC for that row. */
  tableValue: number;
  /** What was given minus `tableValue`; 0 when nothing was given. */
  diff: number;
  steps: number;
}

export interface FinalWorking extends CrStep {
  average: number;
  /** The average sat exactly between two rows, so the higher one was taken. */
  tie: boolean;
  proficiencyBonus: number;
  xp: number;
}

export interface CrEstimate {
  defensive: DefensiveWorking;
  offensive: OffensiveWorking;
  final: FinalWorking;
  /** Something fell off the end of the table and was held at CR 30. */
  offTable: boolean;
}

function step(row: number): CrStep {
  const r = CR_TABLE[row];
  return { cr: r.cr, value: r.value, row };
}

const clampRow = (row: number) => Math.min(LAST_ROW, Math.max(0, row));

/** The row whose range holds `n`; below the table is row 0, above it is the last row. */
function bandRow(n: number, min: (r: CrRow) => number, max: (r: CrRow) => number): number {
  if (n < min(CR_TABLE[0])) return 0;
  const found = CR_TABLE.findIndex((r) => n >= min(r) && n <= max(r));
  return found === -1 ? LAST_ROW : found;
}

/** Every two points is one step, truncated toward zero. */
// `|| 0` keeps a truncated -0 out of the working.
const stepsFor = (diff: number) => Math.trunc(diff / 2) || 0;

export function estimateCr(input: CrInput): CrEstimate {
  const { hp, ac, damagePerRound, attackBonus, saveDc } = input;
  if (![hp, ac, damagePerRound].every(Number.isFinite) || (attackBonus !== undefined && !Number.isFinite(attackBonus)) || (saveDc !== undefined && !Number.isFinite(saveDc))) {
    throw new RangeError("estimateCr needs finite numbers");
  }
  const damage = Math.floor(damagePerRound);
  // Hit points between two whole numbers (6.5) are floored like damage, or they fall in the gap between two rows.
  const hpWhole = Math.floor(hp);

  const hpRow = bandRow(hpWhole, (r) => r.hpMin, (r) => r.hpMax);
  const acDiff = ac - CR_TABLE[hpRow].armorClass;
  const defSteps = stepsFor(acDiff);
  const defRow = hpRow + defSteps;

  const dmgRow = bandRow(damage, (r) => r.damageMin, (r) => r.damageMax);
  const kind = attackBonus !== undefined ? "attack" : saveDc !== undefined ? "save" : "none";
  const given = kind === "attack" ? attackBonus : kind === "save" ? saveDc : undefined;
  const tableValue = kind === "save" ? CR_TABLE[dmgRow].saveDc : CR_TABLE[dmgRow].attackBonus;
  const diff = given === undefined ? 0 : given - tableValue;
  const offSteps = stepsFor(diff);
  const offRow = dmgRow + offSteps;

  const defensive: DefensiveWorking = { ...step(clampRow(defRow)), hpBand: step(hpRow), tableAc: CR_TABLE[hpRow].armorClass, acDiff, steps: defSteps };
  const offensive: OffensiveWorking = { ...step(clampRow(offRow)), damageBand: step(dmgRow), kind, tableValue, diff, steps: offSteps };

  // Nearest row by value; `<=` lets the later (higher) row win an exact tie.
  const average = (defensive.value + offensive.value) / 2;
  let best = 0;
  let bestGap = Infinity;
  let tie = false;
  CR_TABLE.forEach((r, i) => {
    const gap = Math.abs(r.value - average);
    if (gap < bestGap) {
      best = i;
      bestGap = gap;
      tie = false;
    } else if (gap === bestGap) {
      best = i;
      tie = true;
    }
  });
  const row = CR_TABLE[best];
  // A creature with no attacks at all is worth nothing at CR 0.
  const xp = best === 0 && damage < 1 ? 0 : crToXp(row.cr);

  return {
    defensive,
    offensive,
    final: { ...step(best), average, tie, proficiencyBonus: row.proficiencyBonus, xp },
    offTable: hpWhole > CR_TABLE[LAST_ROW].hpMax || damage > CR_TABLE[LAST_ROW].damageMax || defRow > LAST_ROW || offRow > LAST_ROW,
  };
}
