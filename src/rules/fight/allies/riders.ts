// The damage a party member the AI plays (an ally, #1021) adds to a hit, read from the riders of the features it HOLDS (`DamageRider`), never from
// a class or a feature name (#911 wave 8): a homebrew feature with the same rider does the same. Three kinds, told apart by the rider's data:
//  - once per turn (`once_per_turn`, Sneak Attack): added to one hit a turn, when its `needs` holds; only a rider marked `auto` is applied without a person choosing it;
//  - a smite (`cost: { kind: "spell_slot" }`): the choice to spend a slot (or a free cast) for the dice, with the riders that ride `with` it;
//  - always on (no cost, not once per turn, its toggle on or none): added to every hit it rides (Rage damage, Improved Divine Smite).
// Pure and edge-importable (relative `.ts` imports only).

import type { AppliedCondition } from "../../../types/condition.types.ts";
import type { DamageRider } from "../../features/mechanics.types.ts";
import { ridersFor, riderDice, riderFlatValue, weaponDiceFor, type AttackShape, type WeaponDiceRules } from "../../features/resolve.ts";
import type { GrantedFeature } from "../../features/characterFeatures.ts";
import { abilityMod } from "../../abilityScore.ts";
import { proficiencyBonusOf } from "../../proficiencyBonus.ts";
import type { AbilityScores } from "../../../types/multiclass.types.ts";
import { scoresOfRow, type PlayerSheetRow, type PlayerSheets } from "../playerSheet.ts";
import { featureReady, featureUse, heldFeatures, levelOfHeld, type FeatureRef } from "./features.ts";

/** One piece of damage a rider adds to a hit: its dice (or a flat number) and its type (null: the weapon's own). */
export interface RiderHit {
  dice: string;
  type: string | null;
}

const memberOf = (sheets: PlayerSheets, memberId: string): PlayerSheetRow | undefined => sheets.members.find((m) => m.id === memberId);

/** The rider's dice for this member, or null when it cannot be worked out here (a slot rider without a slot, a flat one that sums to nothing). A scaling value of "+2" is the flat number 2. */
function partOf(granted: GrantedFeature, rider: DamageRider, member: PlayerSheetRow, scores: AbilityScores, slotLevel?: number): RiderHit | null {
  let dice: string | null;
  if (rider.dice.kind === "flat") {
    const mods = { str: abilityMod(scores.str), dex: abilityMod(scores.dex), con: abilityMod(scores.con), int: abilityMod(scores.int), wis: abilityMod(scores.wis), cha: abilityMod(scores.cha) };
    const value = riderFlatValue(rider, { classLevel: levelOfHeld(granted, member), proficiencyBonus: proficiencyBonusOf(member), abilityMods: mods });
    dice = value === null || value === 0 ? null : String(value);
  } else {
    dice = riderDice(rider, { scalingValue: granted.scalingValue, ...(slotLevel === undefined ? {} : { slotLevel }) });
  }
  if (dice === null) return null;
  return { dice: dice.replace(/^\+/, ""), type: rider.damage_type === undefined ? null : rider.damage_type };
}

/** What a once-per-turn rider adds and what it must see first (`needs`: null asks nothing). */
export interface OncePerTurnRider extends RiderHit {
  needs: "advantage_or_adjacent_ally" | null;
}

/**
 * RULE once-per-turn (PHB 2014 "Rogue: Sneak Attack"; PHB 2024 "Sneak Attack"): a held rider with `auto`, `once_per_turn` and no cost that rides this attack
 * adds its dice to one hit a turn. Sneak Attack's own condition is the rider's `needs` (advantage on the roll, or another enemy of the target within 5 feet,
 * which the fight judges, `resolve_attack`). The dice are the feature's `scaling` at its class level; the attacks it rides are the rider's `applies_to`
 * over the attack's sheet shape (`ridersFor`). Empty for a member with none, or an attack none rides (a spell, a heavy melee weapon, a custom attack the sheet gave no shape).
 * A rider that waits on a toggle is not one the app switches on by itself, so it is left out.
 */
export function oncePerTurnRiders(sheets: PlayerSheets, memberId: string, shape: AttackShape | null): OncePerTurnRider[] {
  const member = memberOf(sheets, memberId);
  if (member === undefined || shape === null) return [];
  const scores = scoresOfRow(sheets, member);
  const out: OncePerTurnRider[] = [];
  for (const g of heldFeatures(sheets, memberId)) {
    for (const rider of ridersFor(g.mechanics.riders ?? [], shape, new Set())) {
      if (rider.auto !== true || !rider.once_per_turn || rider.cost !== undefined || rider.requires_toggle !== undefined) continue;
      const part = partOf(g, rider, member, scores);
      if (part !== null) out.push({ ...part, needs: rider.needs === undefined ? null : rider.needs });
    }
  }
  return out;
}

/**
 * The dice the tactics weigh a swing by (`withNumbers`), or null: the once-per-turn riders that wait on advantage or an adjacent ally, joined, because the tactics
 * add them when the swing meets that condition. The riders that wait on nothing are `unconditionalOnceDice`.
 */
export function weighedSneakDice(riders: readonly OncePerTurnRider[]): string | null {
  const weighed = riders.filter((r) => r.needs !== null).map((r) => r.dice);
  return weighed.length === 0 ? null : weighed.join("+");
}

/** The dice of the once-per-turn riders that wait on nothing, which the tactics add to the turn's first hit, or null. */
export function unconditionalOnceDice(riders: readonly OncePerTurnRider[]): string | null {
  const dice = riders.filter((r) => r.needs === null).map((r) => r.dice);
  return dice.length === 0 ? null : dice.join("+");
}

/**
 * RULE always-on riders (PHB 2014 "Barbarian: Rage": +2 damage on a Strength weapon attack while raging; "Paladin: Improved Divine Smite": an extra 1d8 radiant damage
 * on every melee weapon hit; PHB 2024 "Rage", "Radiant Strikes"): a held rider marked `auto` ("applies by itself whenever what it states holds"), with no cost, not once per turn, and not riding `with` another rider adds its
 * dice to every hit it rides. A rider without `auto` has a condition only in words (Colossus Slayer's wounded target), which the app cannot see: only the browser's picker offers it. One that waits on a toggle (`requires_toggle`) applies only while the creature holds the condition that toggle gives
 * (`toggleKeysOn`); one limited `against` creature types only against those. A flat amount, so a critical hit does not double it, comes back as the number.
 */
export function alwaysOnRiders(sheets: PlayerSheets, memberId: string, shape: AttackShape | null, conditions: readonly AppliedCondition[], targetKind: string | null): RiderHit[] {
  return alwaysOnWithScope(sheets, memberId, shape, conditions, targetKind).map((r) => r.hit);
}

/**
 * The always-on riders told apart by whether they name a creature type: `general` ones apply to any target (what a roll shared by every target of an area spell can carry),
 * `against` ones are the ones this target's kind meets (which a shared roll cannot hold, so the caller deals them to that target alone). Same rule as `alwaysOnRiders`.
 */
export function alwaysOnRidersSplit(
  sheets: PlayerSheets, memberId: string, shape: AttackShape | null, conditions: readonly AppliedCondition[], targetKind: string | null,
): { general: RiderHit[]; against: RiderHit[] } {
  const all = alwaysOnWithScope(sheets, memberId, shape, conditions, targetKind);
  return { general: all.filter((r) => !r.against).map((r) => r.hit), against: all.filter((r) => r.against).map((r) => r.hit) };
}

function alwaysOnWithScope(
  sheets: PlayerSheets, memberId: string, shape: AttackShape | null, conditions: readonly AppliedCondition[], targetKind: string | null,
): { hit: RiderHit; against: boolean }[] {
  const member = memberOf(sheets, memberId);
  if (member === undefined || shape === null) return [];
  const scores = scoresOfRow(sheets, member);
  const on = toggleKeysOn(sheets, memberId, conditions);
  const out: { hit: RiderHit; against: boolean }[] = [];
  for (const g of heldFeatures(sheets, memberId)) {
    for (const rider of ridersFor(g.mechanics.riders ?? [], shape, on)) {
      if (rider.auto !== true || rider.once_per_turn || rider.cost !== undefined || rider.with !== undefined) continue;
      if (rider.against !== undefined && (targetKind === null || !rider.against.includes(targetKind))) continue;
      const part = partOf(g, rider, member, scores);
      if (part !== null) out.push({ hit: part, against: rider.against !== undefined });
    }
  }
  return out;
}

/**
 * RULE Great Weapon Fighting (SRD 5.1 "Fighting Style"; SRD 5.2 "Great Weapon Fighting"): what the held features' `weapon_dice` do to the damage dice of this attack
 * (`weaponDiceFor` over the attack's sheet shape): reroll a 1 or 2 on the weapon's dice of a two-handed melee attack, or count a 1 or 2 on any damage die as a 3.
 * Null for a member with none that rides this attack, or an attack the sheet gave no shape.
 */
export function allyWeaponDice(sheets: PlayerSheets, memberId: string, shape: AttackShape | null): WeaponDiceRules | null {
  if (shape === null) return null;
  const rules = weaponDiceFor(heldFeatures(sheets, memberId), shape);
  const none = (r: WeaponDiceRules["weapon"]) => r.rerollUpTo === null && r.treatBelowAs === null;
  return none(rules.weapon) && none(rules.all) ? null : rules;
}

/** The keys of the held toggles that are on: the creature bears the condition the toggle gives. */
export function toggleKeysOn(sheets: PlayerSheets, memberId: string, conditions: readonly AppliedCondition[]): Set<string> {
  const on = new Set<string>();
  for (const g of heldFeatures(sheets, memberId)) {
    const toggle = g.mechanics.toggle;
    if (toggle !== undefined && toggle.condition !== undefined && conditions.some((c) => c.name === toggle.condition)) on.add(toggle.key);
  }
  return on;
}

/** What a smite adds to a hit: the slot it spends (null for a free cast), the pieces of damage, and the free use it spends instead. */
export interface Smite {
  slotLevel: number | null;
  dice: RiderHit[];
  /** 2024: the smite is a spell cast as a Bonus Action after the hit, so it needs the Bonus Action. 2014: a feature, no action. */
  needsBonusAction: boolean;
  /** The use that pays a free cast (`uses.free_spell`), or null when a slot pays. */
  free: FeatureRef | null;
}

/**
 * RULE smite (PHB 2014 "Paladin: Divine Smite", from 2nd level; PHB 2024 "Divine Smite", a spell the Paladin always has prepared): a held rider whose `cost` is a spell slot rides
 * a melee weapon hit and, spending a slot, adds its `slot` dice (2d8 radiant plus 1d8 for each slot level above 1st, at most 5d8), with the held riders that ride `with` it whose
 * `against` creature types the target is (1d8 more against a fiend or an undead). In 2014 it costs nothing but the slot; in 2024 it is cast as a Bonus Action after the hit.
 * RULE free smite (PHB 2024 "Paladin's Smite": "can cast it once without expending a spell slot", regained on a Long Rest): a held feature whose `uses.free_spell` names the spell
 * lets the cast of the spell the rider's cost names (`cost.spell`) be made without a slot, at the rider's base level, while a use is left; APP CONVENTION: it is the cast taken first, as it costs no slot.
 * APP CONVENTION otherwise, the ally's tactic and not a rule of the book: it spends the lowest slot the member has unspent (the thrifty choice, the slots being what its spells want too).
 * Not modelled: Pact Magic slots for a smite as a separate choice (the lowest slot of either pool is taken). Null for a member with no such rider, one that rides no part of this attack, or one with no slot and no free cast.
 */
export function smiteFor(sheets: PlayerSheets, memberId: string, shape: AttackShape | null, targetKind: string | null): Smite | null {
  const member = memberOf(sheets, memberId);
  if (member === undefined || shape === null) return null;
  const scores = scoresOfRow(sheets, member);
  const held = heldFeatures(sheets, memberId);
  for (const g of held) {
    const rider = ridersFor(g.mechanics.riders ?? [], shape, new Set()).find((r) => r.cost !== undefined && r.cost.kind === "spell_slot" && r.dice.kind === "slot");
    if (rider === undefined || rider.dice.kind !== "slot") continue;
    const spell = rider.cost?.kind === "spell_slot" ? rider.cost.spell : undefined;
    const freeOf = spell === undefined ? undefined : held.find((h) => h.mechanics.uses?.free_spell === spell && featureReady(featureUse(sheets, memberId, { featureId: h.feature.id, action: null })));
    const free: FeatureRef | null = freeOf === undefined ? null : { featureId: freeOf.feature.id, action: null };
    const slot = free !== null ? undefined : member.spell_slots.filter((s) => s.level >= 1 && s.used < s.max).sort((a, b) => a.level - b.level)[0];
    if (free === null && slot === undefined) return null;
    const base = partOf(g, rider, member, scores, slot === undefined ? rider.dice.base_level : slot.level);
    if (base === null) return null;
    const dice = [base];
    for (const h of held) {
      for (const r of ridersFor(h.mechanics.riders ?? [], shape, new Set())) {
        if (r.with !== rider.label || r.cost !== undefined) continue;
        if (r.against !== undefined && (targetKind === null || !r.against.includes(targetKind))) continue;
        const part = partOf(h, r, member, scores);
        if (part !== null) dice.push(part);
      }
    }
    return { slotLevel: slot === undefined ? null : slot.level, dice, needsBonusAction: member.ruleset === "2024", free };
  }
  return null;
}
