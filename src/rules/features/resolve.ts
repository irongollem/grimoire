import type { AbilityKey } from "../characterCreation.ts";
import { abilityMod } from "../abilityScore.ts";
import type {
  ByLevel,
  DamageRider,
  EffectAdd,
  FeatureChoice,
  FeatureMechanics,
  FeatureScaling,
  FeatureUses,
  Recharge,
  UsesAmount,
  UsesCost,
} from "./mechanics.types.ts";

/**
 * Resolving feature mechanics at a level (#976). Pure: the sheet, the roller
 * and level-up all call these with plain numbers, so the rules live in one
 * place and tests need no component. Levels are levels in the granting class.
 */

/** The nearest listed level at or below `level`; null below the first listed one. */
export function valueAtLevel<T>(values: ByLevel<T>, level: number): T | null {
  let best: number | null = null;
  for (const key of Object.keys(values)) {
    const at = Number(key);
    if (at <= level && (best === null || at > best)) best = at;
  }
  return best === null ? null : values[String(best)];
}

export interface UsesContext {
  classLevel: number;
  proficiencyBonus: number;
  abilityScores: Record<AbilityKey, number>;
}

function baseAmountAt(amount: Exclude<UsesAmount, { kind: "unlimited_from" }>, ctx: UsesContext): number {
  switch (amount.kind) {
    case "fixed":
      return amount.value;
    case "by_level": {
      const v = valueAtLevel(amount.values, ctx.classLevel);
      return v === null ? 0 : v;
    }
    case "proficiency":
      return ctx.proficiencyBonus;
    case "ability_mod":
      return Math.max(amount.min, abilityMod(ctx.abilityScores[amount.ability]) + (amount.bonus ?? 0));
    case "class_level":
      return ctx.classLevel * amount.multiplier;
  }
}

export function usesMaxAt(uses: FeatureUses, ctx: UsesContext): number | "unlimited" {
  const amount = uses.amount;
  if (amount.kind === "unlimited_from") {
    return ctx.classLevel >= amount.level ? "unlimited" : baseAmountAt(amount.below, ctx);
  }
  return baseAmountAt(amount, ctx);
}

/** The recharge in force at a level, after any `recharge_from` change. */
export function rechargeAt(uses: FeatureUses, classLevel: number): Recharge {
  if (uses.recharge_from && classLevel >= uses.recharge_from.level) return uses.recharge_from.recharge;
  return uses.recharge;
}

export function scalingAt(scaling: FeatureScaling, classLevel: number): string | null {
  return valueAtLevel(scaling.values, classLevel);
}

/** Splits "2d8" into its count and die. Slot riders are always a single die type. */
function splitDice(expression: string): { count: number; sides: number } | null {
  const m = expression.trim().match(/^(\d+)d(\d+)$/i);
  return m ? { count: Number(m[1]), sides: Number(m[2]) } : null;
}

export function riderDice(rider: DamageRider, ctx: { scalingValue: string | null; slotLevel?: number }): string | null {
  const dice = rider.dice;
  switch (dice.kind) {
    case "scaling":
      return ctx.scalingValue;
    case "fixed":
      return dice.expression;
    // Worked out from the character, not a dice expression: see `riderFlatValue`.
    case "flat":
      return null;
    case "slot": {
      if (ctx.slotLevel === undefined || ctx.slotLevel < dice.base_level) return null;
      const base = splitDice(dice.base);
      const step = splitDice(dice.per_level);
      if (!base || !step) return null;
      const count = Math.min(dice.max_dice, base.count + step.count * (ctx.slotLevel - dice.base_level));
      return `${count}d${base.sides}`;
    }
  }
}

/** What a flat amount reads from the character at roll time. */
export interface AddContext {
  /** Level in the granting class (a feat's is the character's total level). */
  classLevel: number;
  proficiencyBonus: number;
  abilityMods: Record<AbilityKey, number>;
}

/** The sum of `add` from the character, floored at `min` when given. */
export function sumAdds(add: readonly EffectAdd[], min: number | undefined, ctx: AddContext): number {
  let total = 0;
  for (const a of add) {
    if (a.kind === "ability") total += ctx.abilityMods[a.ability];
    else if (a.kind === "proficiency") total += ctx.proficiencyBonus;
    else total += ctx.classLevel;
  }
  return min === undefined ? total : Math.max(min, total);
}

/**
 * A flat rider's value for this character ("+ your Charisma modifier, minimum
 * +1"), or null for a rider that is not flat. It is added as a modifier, so a
 * critical hit never doubles it.
 */
export function riderFlatValue(rider: DamageRider, ctx: AddContext): number | null {
  return rider.dice.kind === "flat" ? sumAdds(rider.dice.add, rider.dice.min, ctx) : null;
}

export type AttackShape =
  | {
      kind: "weapon";
      melee: boolean;
      finesse: boolean;
      ranged: boolean;
      usesStrength: boolean;
      /** How many hands wield the weapon for this attack: 2 for a two-handed weapon, or a versatile one held in both. */
      hands: 1 | 2;
      /** The wielder holds another weapon in the other hand (a shield or an empty hand is not one). */
      otherWeapon: boolean;
    }
  | { kind: "unarmed" }
  /** A spell's roll; `level` is the spell's own level, 0 for a cantrip (not the slot it was cast with). */
  | { kind: "spell"; level: number };

function targetMatches(target: DamageRider["applies_to"], attack: AttackShape): boolean {
  switch (target) {
    case "weapon":
      return attack.kind === "weapon";
    case "melee_weapon":
      return attack.kind === "weapon" && attack.melee;
    case "melee_strength":
      return attack.kind === "weapon" && attack.melee && attack.usesStrength;
    case "finesse_or_ranged":
      return attack.kind === "weapon" && (attack.finesse || attack.ranged);
    // RULE Dueling (SRD 5.1 "Fighting Style: Dueling"): "When you are wielding a melee weapon in one hand and no other weapons". A shield is fine; a thrown
    // melee weapon is still wielded in one hand when it is thrown (Sage Advice), so the thrown row of a melee weapon counts.
    case "one_handed_alone":
      return attack.kind === "weapon" && attack.melee && attack.hands === 1 && !attack.otherWeapon;
    // RULE Great Weapon Fighting (SRD 5.1): "a melee weapon that you are wielding with two hands ... the weapon must have the two-handed or versatile property".
    // The grip is two hands only for such a weapon (the attack rows set it from those two properties), so the shape alone says it.
    case "melee_two_hands":
      return attack.kind === "weapon" && attack.melee && attack.hands === 2;
    case "unarmed":
      return attack.kind === "unarmed";
    case "spell":
      return attack.kind === "spell";
    case "cantrip":
      return attack.kind === "spell" && attack.level === 0;
  }
}

/** The riders the damage roll may offer: right kind of attack, and its toggle (if any) switched on. */
export function ridersFor(
  riders: DamageRider[],
  attack: AttackShape,
  activeToggles: ReadonlySet<string>,
): DamageRider[] {
  return riders.filter(
    (r) =>
      targetMatches(r.applies_to, attack) &&
      (r.requires_toggle === undefined || activeToggles.has(r.requires_toggle)),
  );
}

/**
 * What the held features do to the damage dice of this attack (Great Weapon Fighting): the rules whose target the attack
 * meets, folded into one. The reroll takes the highest threshold and the floor the highest minimum, so two features that
 * say the same thing never stack; a rule on "all" dice covers the weapon's own dice too, and `weapon` is what covers
 * only the weapon's own (Sage Advice: 2014 Great Weapon Fighting rerolls the weapon's dice, never a rider's).
 */
export interface WeaponDiceRules {
  /** Rules for the weapon's own dice. */
  weapon: { rerollUpTo: number | null; treatBelowAs: number | null };
  /** Rules for every damage die of the roll, the weapon's included. */
  all: { rerollUpTo: number | null; treatBelowAs: number | null };
}

export function weaponDiceFor(granted: readonly { mechanics: FeatureMechanics }[], attack: AttackShape): WeaponDiceRules {
  const out: WeaponDiceRules = {
    weapon: { rerollUpTo: null, treatBelowAs: null },
    all: { rerollUpTo: null, treatBelowAs: null },
  };
  const higher = (a: number | null, b: number | undefined): number | null => (b === undefined ? a : a === null ? b : Math.max(a, b));
  for (const g of granted) {
    for (const rule of g.mechanics.weapon_dice ?? []) {
      if (!targetMatches(rule.applies_to, attack)) continue;
      const into = out[rule.which];
      into.rerollUpTo = higher(into.rerollUpTo, rule.reroll_up_to);
      into.treatBelowAs = higher(into.treatBelowAs, rule.treat_below_as);
    }
  }
  return out;
}

/** How many new picks level-up owes when the granting class goes from `fromLevel` (0 = new) to `toLevel`. */
export function choicePicksDue(
  choice: FeatureChoice,
  grant: { levelsGranted: number[]; fromLevel: number; toLevel: number },
): number {
  const count = choice.count;
  if (count.kind === "per_grant") {
    const grants = grant.levelsGranted.filter((l) => l > grant.fromLevel && l <= grant.toLevel).length;
    return count.amount * grants;
  }
  const to = valueAtLevel(count.values, grant.toLevel);
  const from = valueAtLevel(count.values, grant.fromLevel);
  return Math.max(0, (to === null ? 0 : to) - (from === null ? 0 : from));
}

/** What a rest leaves in a resource. A long rest (and dawn, which it spans) refills everything. */
export function restoredAfterRest(
  entry: { current: number; max: number; rest: Recharge; short_rest_regain?: number },
  rest: "short" | "long",
): number {
  if (rest === "long") return entry.max;
  if (entry.rest === "short" || entry.rest === "turn") return entry.max;
  if (entry.rest === "long" && entry.short_rest_regain !== undefined) {
    return Math.min(entry.max, entry.current + entry.short_rest_regain);
  }
  return entry.current;
}

/**
 * Every distinct pool spend the feature can ask for: using it, switching its
 * toggle on, its sub-actions and its riders. Costs on the same pool key and
 * amount collapse, so "spends 1 Ki" is listed once however many actions say it.
 * A rider that spends a spell slot is not a pool and is left out.
 */
export function costsOf(mechanics: FeatureMechanics): UsesCost[] {
  const found: UsesCost[] = [];
  const add = (cost: UsesCost | undefined) => {
    if (cost && !found.some((c) => c.key === cost.key && c.amount === cost.amount)) {
      found.push({ key: cost.key, amount: cost.amount });
    }
  };
  add(mechanics.spends);
  add(mechanics.toggle?.spends);
  for (const action of mechanics.actions ?? []) add(action.spends);
  for (const rider of mechanics.riders ?? []) {
    if (rider.cost?.kind === "uses") add({ key: rider.cost.key, amount: rider.cost.amount });
  }
  return found;
}

/** The attack shape of a spell's damage roll: `level` is the spell's own level (0 for a cantrip), never the slot it was cast with. */
export function spellShape(level: number): AttackShape {
  return { kind: "spell", level };
}
