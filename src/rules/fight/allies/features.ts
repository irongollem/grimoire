// What a party member the AI plays (an ally, #1021) does in a fight, read from the features it HOLDS (the granted `class_features` rows and
// their `mechanics`, `PlayerSheets.granted`), never from a class, subclass or feature name: a homebrew class with the same data gets the same
// thing (#911 wave 8). A feature says it is a self heal (a bonus action whose effect heals), a toggle that gives a condition, an extra action,
// a bonus action of unarmed strikes, or the die of bare hands (`scaling.use`); this file finds those roles and pays their uses.
// The riders that add damage to a hit are `riders.ts`. Pure and edge-importable (relative `.ts` imports only).

import type { AppliedCondition } from "../../../types/condition.types.ts";
import type { AbilityScores } from "../../../types/multiclass.types.ts";
import type { RulesetKey } from "../../../types/ruleset.types.ts";
import type { Item } from "../../../types/item.types.ts";
import { ridersFor, rechargeAt, scalingAt, sumAdds, usesMaxAt, valueAtLevel, type AttackShape } from "../../features/resolve.ts";
import type { FeatureUses, UsesCost } from "../../features/mechanics.types.ts";
import { payCost, remainingUses, type Remaining } from "../../features/uses.ts";
import { activeToggles, isClassGrant, type GrantedFeature, type ResourcePool, type ResourcesUsed } from "../../features/characterFeatures.ts";
import { has, resolveAttacksPerAction } from "../../../systems/dnd5e/engine/resolve.ts";
import type { DieSize } from "../../../lib/dice/dice.ts";
import { parseExpression } from "../../../lib/dice/dice.ts";
import { abilityMod } from "../../abilityScore.ts";
import { proficiencyBonusOf } from "../../proficiencyBonus.ts";
import { d20Subject } from "../../d20.ts";
import { memberGranted, playerD20Extras, scoresOfRow, type PlayerSheetRow, type PlayerSheets } from "../playerSheet.ts";
import { isRangedWeaponItem } from "../../ammunition.ts";
import { wornGearByMember } from "../../armorClass.ts";
import { inventoryItemRef } from "../../../lib/itemRef.ts";

const memberOf = (sheets: PlayerSheets, memberId: string): PlayerSheetRow | undefined => sheets.members.find((m) => m.id === memberId);

/**
 * The features a member fights with: those it holds, none while it is Wild Shaped (the form's body fights, PHB 2014 "Wild Shape") or
 * when its row was not read.
 */
export function heldFeatures(sheets: PlayerSheets, memberId: string): readonly GrantedFeature[] {
  const member = memberOf(sheets, memberId);
  return member === undefined || member.wildshape_state !== null ? [] : memberGranted(sheets, memberId);
}

/** The level a held feature's numbers read: the granting class's, or the character's for a feat or a trait. */
export const levelOfHeld = (granted: GrantedFeature, member: PlayerSheetRow): number => (isClassGrant(granted.grant) ? granted.grant.classLevel : member.levels_spent);

// ── Extra Attack ────────────────────────────────────────────────────────────────

/** What one attack is, as far as the attacks per action care: whether it is made with a weapon a pact could bind (a held melee weapon, never bare hands). */
export interface ExtraAttackAttack {
  pactWeapon: boolean;
}

/**
 * RULE extra-attack (PHB 2014 "Extra Attack"; PHB 2024 "Extra Attack", "Two Extra Attacks", "Three Extra Attacks"): the Attack action makes as many
 * attacks as the best `attacks_per_action` effect the member holds gives at that feature's class level; "if you gain Extra Attack from more than one
 * source, the extra attacks don't add", so the best counts (the engine's `resolveAttacksPerAction`). An effect limited to the pact weapon (Thirsting Blade)
 * counts for an attack a pact could bind only when the member holds a feature that unlocks the pact weapon (Pact of the Blade). APP CONVENTION: the sheet
 * does not record which weapon is the pact weapon, so every held melee weapon of such a member stands for it. 1 when nothing gives more.
 */
export function attacksPerAttackAction(sheets: PlayerSheets, memberId: string, attack: ExtraAttackAttack): number {
  const member = memberOf(sheets, memberId);
  if (member === undefined) return 1;
  const subject = d20Subject({ ...playerD20Extras(sheets, memberId), conditions: [] });
  const ctx = { ruleset: member.ruleset };
  const bound = attack.pactWeapon && has("pact_weapon", subject, ctx).value;
  return resolveAttacksPerAction(subject, bound ? { ...ctx, attacksWith: "pact_weapon" } : ctx).value;
}

// ── limited uses: the one mechanism every feature below spends through ──────────────────────────────

/** Which held feature, and which of its sub-actions (null: the feature itself), a use is of. */
export interface FeatureRef {
  featureId: string;
  action: string | null;
}

/** A feature the member holds, with the pool it spends and what is left of it. */
export interface FeatureUse {
  ref: FeatureRef;
  granted: GrantedFeature;
  classLevel: number;
  pool: ResourcePool;
  cost: UsesCost;
  /** What the sheet holds now: the stored entry, or the pool's maximum when none is stored (the sheet's own reading). */
  remaining: Remaining;
}

/**
 * The member's use of the feature `ref` names, or null when it does not hold it, is Wild Shaped, or the feature has no uses. The pool's maximum
 * is the sheet's own `usesMaxAt` over the class level; the cost is the sub-action's, else the toggle's, else one use of the feature's own pool.
 */
export function featureUse(sheets: PlayerSheets, memberId: string, ref: FeatureRef): FeatureUse | null {
  const member = memberOf(sheets, memberId);
  const granted = heldFeatures(sheets, memberId).find((g) => g.feature.id === ref.featureId);
  if (member === undefined || granted === undefined) return null;
  const uses: FeatureUses | undefined = granted.mechanics.uses;
  if (uses === undefined) return null;
  const classLevel = levelOfHeld(granted, member);
  const spends = ref.action === null ? granted.mechanics.toggle?.spends : granted.mechanics.actions?.find((a) => a.name === ref.action)?.spends;
  const cost: UsesCost = spends === undefined ? { key: uses.key, amount: 1 } : spends;
  const scores = scoresOfRow(sheets, member);
  const pool: ResourcePool = {
    key: uses.key,
    label: uses.label,
    max: usesMaxAt(uses, { classLevel, proficiencyBonus: proficiencyBonusOf(member), abilityScores: scores }),
    recharge: rechargeAt(uses, classLevel),
    shortRestRegain: uses.short_rest_regain === undefined ? null : uses.short_rest_regain,
    pool: uses.pool,
    sources: [],
  };
  return { ref, granted, classLevel, pool, cost, remaining: remainingUses(member.resources_used, [pool], cost.key) };
}

/** Whether the use can be paid now. */
export function featureReady(use: FeatureUse | null): use is FeatureUse {
  return use !== null && use.remaining !== null && (use.remaining === "unlimited" || use.remaining >= use.cost.amount);
}

/** The ready use of a feature, or null: the question every role below asks. */
const readyUse = (sheets: PlayerSheets, memberId: string, ref: FeatureRef): FeatureUse | null => {
  const use = featureUse(sheets, memberId, ref);
  return featureReady(use) ? use : null;
};

/** What using a feature once leaves spent on the sheet, and the maximum of the pool it came from. */
export interface FeatureSpend {
  used: ResourcesUsed;
  key: string;
  max: number;
}

/**
 * The sheet's `resources_used` after the feature is used once (`payCost`, the sheet's own spend), with the pool's maximum, or
 * null when nothing is written: the pool is unlimited (2014 Rage at 20th level) or cannot be paid.
 */
export function featureSpend(sheets: PlayerSheets, memberId: string, ref: FeatureRef): FeatureSpend | null {
  const use = featureUse(sheets, memberId, ref);
  const member = memberOf(sheets, memberId);
  if (!featureReady(use) || member === undefined || use.remaining === "unlimited" || use.remaining === null) return null;
  if (use.pool.max === "unlimited") return null;
  return { used: payCost(member.resources_used, [use.pool], use.cost), key: use.pool.key, max: use.pool.max };
}

/**
 * `featureSpend`'s write, kept in the sheet in memory so a second turn in the same request finds the use the first left. The
 * pool's maximum is kept beside the sheet, not in its entries, for the write to the database (`sheetSpends`).
 */
export function settleFeatureSpend(sheets: PlayerSheets, memberId: string, spend: FeatureSpend): void {
  const at = sheets.members.findIndex((m) => m.id === memberId);
  if (at === -1) return;
  sheets.members[at] = { ...sheets.members[at], resources_used: spend.used };
  const maxima = sheets.poolMax ?? (sheets.poolMax = {});
  maxima[memberId] = { ...(Object.hasOwn(maxima, memberId) ? maxima[memberId] : {}), [spend.key]: spend.max };
}

// ── what a feature is for, read from its data ──────────────────────────────────────────────────────

/** A bonus action that heals the creature itself and has a use left: its dice and what is added, rolled by the fight. */
export interface SelfHeal {
  ref: FeatureRef;
  name: string;
  counts: Partial<Record<DieSize, number>>;
  modifier: number;
}

/**
 * RULE self-heal (PHB 2014 "Fighter: Second Wind"; PHB 2024 "Second Wind", and any feature whose row says so): a held feature that is a Bonus Action whose
 * `effect` heals, with a use left, restores the dice at the class level plus what the effect adds (1d10 + the class level). Null when none is held
 * and ready.
 */
export function selfHeal(sheets: PlayerSheets, memberId: string): SelfHeal | null {
  const member = memberOf(sheets, memberId);
  if (member === undefined) return null;
  for (const g of heldFeatures(sheets, memberId)) {
    const effect = g.mechanics.effect;
    if (g.mechanics.activation !== "bonus_action" || effect === undefined || effect.kind !== "heal" || effect.dice === undefined) continue;
    const ref: FeatureRef = { featureId: g.feature.id, action: null };
    const use = readyUse(sheets, memberId, ref);
    if (use === null) continue;
    const dice = valueAtLevel(effect.dice, use.classLevel);
    const parsed = parseExpression(dice);
    if (parsed === null) continue;
    const counts: Partial<Record<DieSize, number>> = {};
    for (const t of parsed.terms) counts[t.sides as DieSize] = (counts[t.sides as DieSize] ?? 0) + t.count;
    const scores = scoresOfRow(sheets, member);
    const mods = { str: abilityMod(scores.str), dex: abilityMod(scores.dex), con: abilityMod(scores.con), int: abilityMod(scores.int), wis: abilityMod(scores.wis), cha: abilityMod(scores.cha) };
    const modifier = parsed.modifier + sumAdds(effect.add ?? [], effect.min, { classLevel: use.classLevel, proficiencyBonus: proficiencyBonusOf(member), abilityMods: mods });
    return { ref, name: g.feature.name, counts, modifier };
  }
  return null;
}

/** A held feature's toggle that puts a condition on the creature when switched on in a fight (Rage: "Raging"). */
export interface ConditionToggle {
  ref: FeatureRef;
  granted: GrantedFeature;
  /** The toggle's key: the riders that need it name it (`requires_toggle`), and the sheet keeps it on as `<key>_active`. */
  key: string;
  label: string;
  condition: string;
}

/** The held toggle that gives a condition, or null. Whether it can be paid is `featureReady`. */
export function conditionToggle(sheets: PlayerSheets, memberId: string): ConditionToggle | null {
  for (const g of heldFeatures(sheets, memberId)) {
    const toggle = g.mechanics.toggle;
    if (toggle === undefined || toggle.condition === undefined || g.mechanics.uses === undefined) continue;
    return { ref: { featureId: g.feature.id, action: null }, granted: g, key: toggle.key, label: toggle.label, condition: toggle.condition };
  }
  return null;
}

/** Whether a rider of the toggle's feature (or another's that needs the toggle) rides this attack: the reason to switch it on for it. */
export function toggleRides(sheets: PlayerSheets, memberId: string, toggle: ConditionToggle, shape: AttackShape | null): boolean {
  if (shape === null) return false;
  const on = new Set([toggle.key]);
  return heldFeatures(sheets, memberId).some((g) => ridersFor(g.mechanics.riders ?? [], shape, on).some((r) => r.requires_toggle === toggle.key));
}

/**
 * The condition `toggle` puts on `moverId`. The book's Rage lasts one minute (ten rounds) in 2014 and until the end of the bearer's next turn in 2024
 * (`ragingCondition`); any other toggle's condition lasts a minute. Sourced on its own bearer with the toggle's label, which marks the condition as the one the
 * server runs for this combatant.
 */
export function toggleCondition(toggle: Pick<ConditionToggle, "condition" | "label">, moverId: string, ruleset: RulesetKey): AppliedCondition {
  return toggle.condition === RAGING ? ragingCondition(moverId, ruleset, toggle.label) : { name: toggle.condition, source: { id: moverId, spell: toggle.label }, ends: { kind: "rounds", remaining: 10 } };
}

/**
 * The toggle the sheet says is already on (`class_choices.<key>_active`, switched on when a player starts it by hand, `withToggle`): a creature whose
 * player started it before the fight. Null for a member with no such toggle, or Wild Shaped. The sheet keeps no time left, so the fight gives it the full duration.
 */
export function toggleOnSheet(sheets: PlayerSheets, memberId: string): ConditionToggle | null {
  const member = memberOf(sheets, memberId);
  const toggle = conditionToggle(sheets, memberId);
  return member !== undefined && toggle !== null && activeToggles(member.class_choices).has(toggle.key) ? toggle : null;
}

/** A feature that gives one more action this turn (its `effect` is `extra_action`) and has a use left. */
export function extraActionFeature(sheets: PlayerSheets, memberId: string): FeatureUse | null {
  for (const g of heldFeatures(sheets, memberId)) {
    if (g.mechanics.effect?.kind !== "extra_action") continue;
    const use = readyUse(sheets, memberId, { featureId: g.feature.id, action: null });
    if (use !== null) return use;
  }
  return null;
}

/** A Bonus Action of unarmed strikes (a sub-action whose effect is `unarmed_strikes`): how many, and what it spends (null: nothing, the free strike). */
export interface StrikeAction {
  ref: FeatureRef;
  name: string;
  count: number;
  /** Whether it spends from a pool (it is ready only while one is left). */
  costed: boolean;
}

/**
 * The Bonus Actions of unarmed strikes the member can take now: each held feature's sub-action that is a Bonus Action whose effect is `unarmed_strikes`, with the count at
 * its class level. A costed one needs its pool to have enough left. A free one (Martial Arts' bonus strike) is offered only while the member's bare hands are
 * trained (`monkTraining`) when it holds the die of bare hands; one that holds none has nothing to ask.
 */
export function strikeActions(sheets: PlayerSheets, memberId: string): StrikeAction[] {
  const member = memberOf(sheets, memberId);
  if (member === undefined) return [];
  const out: StrikeAction[] = [];
  for (const g of heldFeatures(sheets, memberId)) {
    for (const action of g.mechanics.actions ?? []) {
      const effect = action.effect;
      if (action.activation !== "bonus_action" || effect === undefined || effect.kind !== "unarmed_strikes" || effect.count === undefined) continue;
      const level = levelOfHeld(g, member);
      const count = valueAtLevel(effect.count, level);
      if (count === null) continue;
      const ref: FeatureRef = { featureId: g.feature.id, action: action.name };
      const costed = action.spends !== undefined;
      if (costed ? readyUse(sheets, memberId, ref) === null : unarmedDie(sheets, memberId) !== null && monkTraining(sheets, memberId) === null) continue;
      out.push({ ref, name: action.name, count, costed });
    }
  }
  return out;
}

// ── the die of bare hands ─────────────────────────────────────────────────────────────────────────

/** The die the member's bare hands deal at its level ("d4" in 2014, "1d6" in 2024: the held scaling whose `use` is `unarmed_die`), or null for a member that has none. */
export function unarmedDie(sheets: PlayerSheets, memberId: string): string | null {
  const member = memberOf(sheets, memberId);
  if (member === undefined) return null;
  for (const g of heldFeatures(sheets, memberId)) {
    const scaling = g.mechanics.scaling;
    if (scaling !== undefined && scaling.use === "unarmed_die") return scalingAt(scaling, levelOfHeld(g, member));
  }
  return null;
}

/** The Strength and Dexterity modifiers, for the unarmed strike of a creature with the die of bare hands (the better of the two). */
export const bestOfStrAndDex = (scores: Pick<AbilityScores, "str" | "dex">): number => Math.max(abilityMod(scores.str), abilityMod(scores.dex));

/**
 * RULE monk-weapons (PHB 2014 "Monk: Martial Arts", "Monk Weapons": shortswords and any simple melee weapons that don't have the two-handed or heavy property;
 * PHB 2024 "Martial Arts": Simple melee weapons and Martial melee weapons that have the Light property). A weapon's category is its `subtype` ("Simple Melee
 * Weapons", "Martial Melee Weapons"); a weapon with no category in it is not one the app can call a monk weapon, except a shortsword by name (2014). A ranged
 * weapon (an ammunition weapon, a "Ranged" category) is never one.
 */
export function isMonkWeapon(item: Item, ruleset: RulesetKey): boolean {
  if (item.item_type !== "weapon" || isRangedWeaponItem(item)) return false;
  const subtype = (item.subtype === null ? "" : item.subtype).toLowerCase();
  const properties = item.properties.map((p) => p.toLowerCase());
  const simple = subtype.startsWith("simple");
  const martial = subtype.startsWith("martial");
  if (ruleset === "2024") return simple || (martial && properties.includes("light"));
  const shortsword = subtype.includes("shortsword") || item.name.trim().toLowerCase() === "shortsword";
  return shortsword || (simple && !properties.includes("two-handed") && !properties.includes("heavy"));
}

/** What a creature's bare-hands training gives it right now: the die, or null when it does not apply (`monkTraining`). */
export interface MonkTraining {
  die: string;
  ruleset: RulesetKey;
}

/**
 * RULE martial-arts-conditions (PHB 2014 "Monk: Martial Arts": the benefits apply "while you are unarmed or wielding only monk weapons, and you aren't wearing
 * armor or wielding a shield"; PHB 2024 "Martial Arts": "while you are unarmed or using only Monk weapons and you aren't wearing armor or wielding a Shield").
 * Null for a member that holds no die of bare hands (`unarmedDie`), a Wild Shaped one, one wearing body armor or holding a shield, or holding a weapon that is not a monk weapon.
 */
export function monkTraining(sheets: PlayerSheets, memberId: string): MonkTraining | null {
  const member = memberOf(sheets, memberId);
  const die = unarmedDie(sheets, memberId);
  if (member === undefined || die === null) return null;
  const worn = wornGearByMember(sheets.inventory, sheets.items)[memberId] ?? [];
  if (worn.some((g) => (g.slot === "body" && g.item.item_type === "armor") || g.item.item_type === "shield")) return null;
  const held = sheets.inventory.filter((inv) => inv.carried_by === memberId && (inv.slot === "main_hand" || inv.slot === "off_hand"));
  for (const inv of held) {
    const ref = inventoryItemRef(inv);
    const item = ref === null ? undefined : sheets.items.find((i) => i.id === ref);
    if (item !== undefined && item.item_type === "weapon" && !isMonkWeapon(item, member.ruleset)) return null;
  }
  return { die, ruleset: member.ruleset };
}

// ── the Raging condition ──────────────────────────────────────────────────────────────────────────

/**
 * The name of the condition a Rage puts on a creature: the one condition whose end the book states by edition (`ragingCondition`) and whose damage
 * and resistance the engine's condition table gives. Keyed on the condition, not on a class or a feature: any toggle that gives it ends the same way.
 */
export const RAGING = "Raging";

/**
 * The Raging condition. PHB 2014 "Rage": one minute, ten rounds, which also ends it with the fight (`conditionsAfterFight` drops a condition with an end).
 * PHB 2024 "Rage": it lasts until the end of the bearer's next turn, so it is a `turn` end on the bearer, and it is carried on by
 * attacking on that turn (`rage.ts`). A condition applied during the bearer's own turn survives that turn's end, so a Rage started this turn lasts
 * through the next one, as the book says. `label` is the toggle's, which marks the condition as the one the server runs.
 */
export function ragingCondition(moverId: string, ruleset: RulesetKey, label: string): AppliedCondition {
  const ends: AppliedCondition["ends"] = ruleset === "2024" ? { kind: "turn", at: "end", of: "self" } : { kind: "rounds", remaining: 10 };
  return { name: RAGING, source: { id: moverId, spell: label }, ends };
}
