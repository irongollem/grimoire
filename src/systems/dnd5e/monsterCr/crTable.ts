/**
 * The published 5e monster-building numbers, one row per challenge rating (#1449): what a creature of that rating
 * typically has. These are game mechanics; the card's wording around them is ours. Row index is the unit the method
 * steps in: 0, 1/8, 1/4, 1/2, 1, 2 ... 30 are 34 consecutive rows, one step each.
 *
 * Hit point ranges and damage-per-round ranges are contiguous, so every whole number from 1 to 850 (hit points) and
 * 0 to 320 (damage) falls in exactly one row; `crMethod.test.ts` holds that.
 */

export interface CrRow {
  cr: string;
  /** The numeric value of `cr` ("1/4" is 0.25). */
  value: number;
  proficiencyBonus: number;
  armorClass: number;
  hpMin: number;
  hpMax: number;
  attackBonus: number;
  damageMin: number;
  damageMax: number;
  saveDc: number;
  xp: number;
}

/** [cr, value, proficiency, AC, hpMin, hpMax, attack bonus, damageMin, damageMax, save DC, xp] */
type Raw = readonly [string, number, number, number, number, number, number, number, number, number, number];

const RAW: readonly Raw[] = [
  ["0", 0, 2, 13, 1, 6, 3, 0, 1, 13, 10],
  ["1/8", 0.125, 2, 13, 7, 35, 3, 2, 3, 13, 25],
  ["1/4", 0.25, 2, 13, 36, 49, 3, 4, 5, 13, 50],
  ["1/2", 0.5, 2, 13, 50, 70, 3, 6, 8, 13, 100],
  ["1", 1, 2, 13, 71, 85, 3, 9, 14, 13, 200],
  ["2", 2, 2, 13, 86, 100, 3, 15, 20, 13, 450],
  ["3", 3, 2, 13, 101, 115, 4, 21, 26, 13, 700],
  ["4", 4, 2, 14, 116, 130, 5, 27, 32, 14, 1100],
  ["5", 5, 3, 15, 131, 145, 6, 33, 38, 15, 1800],
  ["6", 6, 3, 15, 146, 160, 6, 39, 44, 15, 2300],
  ["7", 7, 3, 15, 161, 175, 6, 45, 50, 15, 2900],
  ["8", 8, 3, 16, 176, 190, 7, 51, 56, 16, 3900],
  ["9", 9, 4, 16, 191, 205, 7, 57, 62, 16, 5000],
  ["10", 10, 4, 17, 206, 220, 7, 63, 68, 16, 5900],
  ["11", 11, 4, 17, 221, 235, 8, 69, 74, 17, 7200],
  ["12", 12, 4, 17, 236, 250, 8, 75, 80, 17, 8400],
  ["13", 13, 5, 18, 251, 265, 8, 81, 86, 18, 10000],
  ["14", 14, 5, 18, 266, 280, 8, 87, 92, 18, 11500],
  ["15", 15, 5, 18, 281, 295, 8, 93, 98, 18, 13000],
  ["16", 16, 5, 18, 296, 310, 9, 99, 104, 18, 15000],
  ["17", 17, 6, 19, 311, 325, 10, 105, 110, 19, 18000],
  ["18", 18, 6, 19, 326, 340, 10, 111, 116, 19, 20000],
  ["19", 19, 6, 19, 341, 355, 10, 117, 122, 19, 22000],
  ["20", 20, 6, 19, 356, 400, 10, 123, 140, 19, 25000],
  ["21", 21, 7, 19, 401, 445, 11, 141, 158, 20, 33000],
  ["22", 22, 7, 19, 446, 490, 11, 159, 176, 20, 41000],
  ["23", 23, 7, 19, 491, 535, 11, 177, 194, 20, 50000],
  ["24", 24, 7, 19, 536, 580, 12, 195, 212, 21, 62000],
  ["25", 25, 8, 19, 581, 625, 12, 213, 230, 21, 75000],
  ["26", 26, 8, 19, 626, 670, 12, 231, 248, 21, 90000],
  ["27", 27, 8, 19, 671, 715, 13, 249, 266, 22, 105000],
  ["28", 28, 8, 19, 716, 760, 13, 267, 284, 22, 120000],
  ["29", 29, 9, 19, 761, 805, 13, 285, 302, 22, 135000],
  ["30", 30, 9, 19, 806, 850, 14, 303, 320, 23, 155000],
];

export const CR_TABLE: readonly CrRow[] = RAW.map(([cr, value, proficiencyBonus, armorClass, hpMin, hpMax, attackBonus, damageMin, damageMax, saveDc, xp]) => ({
  cr,
  value,
  proficiencyBonus,
  armorClass,
  hpMin,
  hpMax,
  attackBonus,
  damageMin,
  damageMax,
  saveDc,
  xp,
}));
