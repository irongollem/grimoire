import { ALL_DICE, parseExpression, parsedToCounts, type DieSize } from "../../lib/dice/dice.ts";
import type { DieRule } from "../../lib/dice/dieRules.ts";
import type { WeaponDiceRules } from "./resolve.ts";

/**
 * Putting a weapon's damage and its riders into one roll (#976). Pure: the
 * player's Combat tab and the encounter runner both assemble through this, so a
 * critical hit means the same thing on both.
 *
 * A critical hit doubles every die, riders' dice included (PHB 2014 and 2024:
 * "roll all of the attack's damage dice twice"), and never a modifier. A rider
 * whose value is flat ("+2" from Rage) is a modifier, so it is added once.
 */

export interface DamageInput {
  /** The weapon's own damage expression ("1d8"). A modifier inside it is kept. */
  base: string;
  /** The ability modifier (and any other flat bonus) on top of the expression. */
  modifier: number;
  /** The riders the player ticked; `dice` is a dice or flat expression ("3d6", "+2"). */
  riders: { dice: string }[];
  critical: boolean;
}

export interface AssembledDamage {
  counts: Partial<Record<DieSize, number>>;
  modifier: number;
  /** Readable pieces for the roll's label: ["2d8", "6d6", "+5"]. */
  parts: string[];
}

export function assembleDamage(input: DamageInput): AssembledDamage {
  const base = parseExpression(input.base);
  if (!base) throw new Error(`Cannot read the damage expression "${input.base}"`);

  const terms = [...base.terms];
  let modifier = input.modifier + base.modifier;
  for (const rider of input.riders) {
    const parsed = parseExpression(rider.dice);
    if (!parsed) throw new Error(`Cannot read the rider damage "${rider.dice}"`);
    terms.push(...parsed.terms);
    modifier += parsed.modifier;
  }

  const factor = input.critical ? 2 : 1;
  // Same die size merges into one entry so "2d8 + 6d6" never lists a die twice.
  const merged = new Map<number, number>();
  for (const t of terms) merged.set(t.sides, (merged.get(t.sides) ?? 0) + t.count * factor);
  const doubled = [...merged].map(([sides, count]) => ({ count, sides }));

  const parts = doubled.map(t => `${t.count}d${t.sides}`);
  if (modifier !== 0) parts.push(modifier > 0 ? `+${modifier}` : String(modifier));
  return { counts: parsedToCounts(doubled), modifier, parts };
}

/** "d4" and "1d6" both mean one die; the catalogue writes the Martial Arts die both ways. */
function wholeDie(die: string): string {
  return /^d\d+$/i.test(die.trim()) ? `1${die.trim()}` : die.trim();
}

/**
 * An Unarmed Strike's damage: the flat 1 + Strength (never below 0: the book
 * sets no floor of 1, so a Strength 8 strike deals 0), or a Monk's
 * Martial Arts die plus the better of Strength and Dexterity. The flat case has
 * no dice, so `base` is "0".
 */
export function unarmedDamageBase(input: { strMod: number; dexMod: number; martialArtsDie: string | null }): {
  base: string;
  modifier: number;
} {
  if (input.martialArtsDie) {
    return { base: wholeDie(input.martialArtsDie), modifier: Math.max(input.strMod, input.dexMod) };
  }
  return { base: "0", modifier: Math.max(0, 1 + input.strMod) };
}

/** What an Unarmed Strike's damage reads as on a button: "3" for the flat 1 + Strength, "1d6 + 3" with a Martial Arts die. */
export function unarmedDamageText(damage: { base: string; modifier: number }): string {
  if (damage.base === "0") return String(damage.modifier);
  if (damage.modifier === 0) return damage.base;
  return `${damage.base} ${damage.modifier > 0 ? "+" : "−"} ${Math.abs(damage.modifier)}`;
}

/**
 * The die rules a damage roll is made under (Great Weapon Fighting): the rules of the held features (`weaponDiceFor`) laid over the dice the roll throws.
 * The weapon's own dice are the first of their size in the pool (`assembleDamage` merges a rider's dice of the same size behind them), doubled on a critical
 * hit like every die, so a rule on "the weapon's dice" covers exactly those and never a rider's. A rule on "every die" covers the whole of that size.
 */
export function dieRulesFor(rules: WeaponDiceRules, weaponBase: string, counts: Partial<Record<DieSize, number>>, critical: boolean): DieRule[] {
  const own = parsedToCounts(parseExpression(weaponBase)?.terms ?? []);
  const factor = critical ? 2 : 1;
  const out: DieRule[] = [];
  const add = (sides: DieSize, count: number, rule: WeaponDiceRules["weapon"]) => {
    if (count === 0 || (rule.rerollUpTo === null && rule.treatBelowAs === null)) return;
    out.push({
      sides,
      count,
      ...(rule.rerollUpTo === null ? {} : { rerollUpTo: rule.rerollUpTo }),
      ...(rule.treatBelowAs === null ? {} : { minFace: rule.treatBelowAs }),
    });
  };
  for (const sides of ALL_DICE) {
    add(sides, Math.min((own[sides] ?? 0) * factor, counts[sides] ?? 0), rules.weapon);
    add(sides, counts[sides] ?? 0, rules.all);
  }
  return out;
}

/** What the die rules say in words, for the prompt of a physical roll (the player rerolls by hand and types what stands). Empty when there are none. */
export function dieRuleNotes(rules: WeaponDiceRules): string[] {
  const notes: string[] = [];
  for (const [whose, rule] of [["the weapon's own dice", rules.weapon], ["every damage die", rules.all]] as const) {
    if (rule.rerollUpTo !== null) notes.push(`Reroll a die of ${rule.rerollUpTo} or less once on ${whose} and type the new face.`);
    if (rule.treatBelowAs !== null) notes.push(`Count a die below ${rule.treatBelowAs} as ${rule.treatBelowAs} on ${whose}.`);
  }
  return notes;
}
