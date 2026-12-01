/** An attack: the roll to hit, the DM's override of it, and the one-call version that runs it through to the damage taken off (#1201 stage 3). See `context.ts` for how a resolution is driven. */
import type { RollResult } from "../../../lib/dice/dice.ts";
import type { RollMode } from "../../../systems/dnd5e/dice/rollMode.ts";
import type { RunCombatant } from "../../../types/encounter.types.ts";
import type { AttackStructure, DamagePart, StatBlockEntry } from "../../../types/statBlock.types.ts";
import type { Sourced } from "../../../systems/dnd5e/engine/effects.types.ts";
import { reasonLabels } from "../../../systems/dnd5e/engine/reasons.ts";
import { attackRollMode, entryWeapon, entryWith, autoCritOnHit, resolveAttack as resolveAttackRoll } from "../../combat/attackRoll.ts";
import { automaticExtra } from "../../items/weaponMagic.ts";
import { d20Subject, flooredDie } from "../../d20.ts";
import { resolveCritRange } from "../../../systems/dnd5e/engine/resolve.ts";
import type { ResolvedAction } from "../fightState.ts";
import { coverBonus, type Cover } from "../terrain/sight.ts";
import { rollBoons } from "./boonRolls.ts";
import { ActionRefused, d20CreatureOf, keptD20, rollD20, tracked, type ResolutionCommand, type ResolutionContext, type RollOptions } from "./context.ts";
import { appliedDamage, applyDamage, rollDamageParts, type DamageAmount, type DamageApplied } from "./damage.ts";
import { resolveSaveOn, type SaveResolved } from "./saves.ts";

export interface AttackOutcome {
  attacker: RunCombatant;
  target: RunCombatant;
  entry: StatBlockEntry;
  delivery: "melee" | "ranged";
  mode: RollMode;
  /** Why the roll is what it is, one sentence per source (`reasonLabels`): the mode's sources and what the d20 answer adds. */
  reasons: string[];
  /** Effects that would apply if a part of the roll the fight does not state were known (`D20Result.offers`), for the DM to accept. */
  offers: Sourced[];
  /** The kept d20. */
  natural: number;
  /** d20 (raised to a floor on the natural roll, if one applies) + attack bonus + what the d20 answer adds (2024 Exhaustion ...) + dice rolled after it. */
  total: number;
  /** The AC the roll was compared against: the target's own plus `coverAc`; null when its printed AC has none, so the DM rules. */
  targetAc: number | null;
  /** The cover the target had against the attacker, null when none was known (the browser never supplies it). Total cover refuses before the roll, so it is never "total" here. */
  cover: Cover | null;
  /** The part of `targetAc` that is cover: +2 for half, +5 for three-quarters, else 0. */
  coverAc: 0 | 2 | 5;
  /** Null only when AC is unreadable and the die alone does not decide (not a natural 1 or 20). */
  hit: boolean | null;
  critical: boolean;
  fumble: boolean;
  /** True when the critical comes from the target's state (Paralyzed or Unconscious within 5 ft), not the die. */
  autoCrit: boolean;
  /** What to pass to `rollDamageParts` (with `critical`); null on a miss or an undecided hit. */
  damageParts: DamagePart[] | null;
  roll: RollResult;
  /** A Reaction the target took after the roll (Shield, #1021): `by` is its instance id. `targetAc` is then the armour class it raised. */
  reaction?: { by: string; spell: string };
}

export interface AttackInput extends RollOptions {
  attacker: RunCombatant;
  entry: StatBlockEntry;
  target: RunCombatant;
  dmMode?: RollMode;
  /** The attacker is within 5 feet of the target: Prone's advantage and the critical on a Paralyzed or Unconscious target. */
  withinFiveFeet: boolean;
  /** A hostile that is not incapacitated stands within 5 feet of the ATTACKER (`rangedAttackFacts`): a ranged attack then has disadvantage. */
  hostileWithinFiveFeetOfAttacker?: boolean;
  /** The target is beyond the normal range (`rangedAttackFacts`): a ranged attack then has disadvantage. */
  longRange?: boolean;
  delivery?: "melee" | "ranged";
  /** Offers the DM accepted from this roll's `offers` (`AttackOutcome.offers`): they join the one composition when it is rolled again. */
  accepted?: readonly Sourced[];
  /** What the attack is made with, where the caller knows it (a spell attack); else read from the entry's printed attack line (`attackWith`). Unstated, an effect that waits on it is offered. */
  with?: "weapon" | "spell" | "unarmed";
  /** A further penalty on the roll to hit, 0 or less, added to what the d20 answer adds (app convention: the caller's own, e.g. a called shot). */
  extraPenalty?: number;
}

/**
 * Roll an attack at a target. Null when nobody makes the roll. `delivery` only
 * matters for a melee-or-ranged attack; it defaults to melee within 5 feet and
 * ranged beyond.
 */
export async function rollToHit(ctx: ResolutionContext, input: AttackInput): Promise<AttackOutcome | null> {
  const { attacker, entry, target } = input;
  const attack = entry.structured.attack;
  if (!attack) throw new ActionRefused(`"${entry.name}" has no structured attack to roll`);
  const delivery =
    attack.delivery === "melee_or_ranged" ? (input.delivery ?? (input.withinFiveFeet ? "melee" : "ranged")) : attack.delivery;

  // The Flanking rule, when the table has it on: only a melee attack is asked.
  const flanking = delivery === "melee" && ctx.flankingFor !== undefined ? ctx.flankingFor(ctx.live(attacker), ctx.live(target)) : undefined;
  const d20 = attackRollMode({
    attacker: d20CreatureOf(ctx, attacker),
    target: d20CreatureOf(ctx, target),
    delivery,
    with: input.with === undefined ? entryWith(entry) : input.with,
    ...(entryWeapon(entry) === undefined ? {} : { weapon: entryWeapon(entry) }),
    ...(input.accepted === undefined ? {} : { accepted: input.accepted }),
    withinFiveFeet: input.withinFiveFeet,
    hostileWithinFiveFeetOfAttacker: input.hostileWithinFiveFeetOfAttacker,
    longRange: input.longRange,
    ...(flanking === undefined ? {} : { flanking }),
    ruleset: ctx.ruleset,
    dmMode: input.dmMode,
  });
  const { mode } = d20;
  const reasons = reasonLabels(d20.reasons, mode);
  const d20Bonus = d20.bonus + (input.extraPenalty ?? 0);
  // Looked up before the die is thrown: a lookup that refuses (the server cannot know a player's sheet AC) should not cost a roll.
  // The AC already carries the target's boons (`armorClassFor`), read from the combatant as the fight holds it now: a boon that just ended is gone.
  const armorClass = ctx.armorClassFor(ctx.live(target));
  // Cover likewise: PHB 2014 ch. 9, a target with total cover cannot be targeted directly by an attack.
  const cover = ctx.coverFor ? ctx.coverFor(attacker, target) : null;
  if (cover === "total") throw new ActionRefused(`${target.name} has total cover from ${attacker.name}, so it cannot be targeted by "${entry.name}".`);
  const coverAc = cover === null ? 0 : coverBonus(cover).ac;
  // RULE shield-of-faith (PHB "Shield of Faith"): +2 AC, on top of the armour and of cover; it is in `armorClass` already, so it is counted once.
  let targetAc = armorClass === null ? null : armorClass + coverAc;
  const roll = await rollD20(ctx, `${entry.name} attack vs ${target.name}`, attack.bonus + d20Bonus, d20, attacker, input);
  if (!roll) return null;
  // An attack made is an attack seen, hit or miss, and of the delivery it was made with (#1021).
  ctx.apply({ type: "show_deed", instanceId: attacker.instance_id, deed: delivery === "ranged" ? { ranged: 1 } : { melee: 1 } });

  const natural = keptD20(roll);
  // RULE critical-range (PHB 2014 "Champion: Improved Critical": weapon attacks score a critical hit on a 19 or 20): the lowest natural roll that is a
  // critical hit is the attacker's own, from the crit_range effects of the features it holds, for the kind of attack this one is.
  const made = input.with === undefined ? entryWith(entry) : input.with;
  const own = resolveCritRange(d20Subject(d20CreatureOf(ctx, attacker)), { ruleset: ctx.ruleset, ...(made === undefined ? {} : { attackWith: made }) }).value;
  const critOn = attack.weapon === undefined ? own : Math.min(own, attack.weapon.critFrom);
  const autoCrit = autoCritOnHit(d20CreatureOf(ctx, target), input.withinFiveFeet, ctx.ruleset);
  const fumble = natural === 1;
  // RULE bless (PHB "Bless"): the d4 is added to the attack roll after the d20, so the natural 1 and 20 are still read on the d20 alone.
  // A floor on the natural roll raises the die the total uses and nothing else: the natural 1 and 20 stay as they fell.
  const boons = await rollBoons(ctx, attacker, "attack", input, d20);
  const bonus = attack.bonus + boons.total;
  const total = flooredDie(natural, d20.floor) + bonus + d20Bonus;
  // The rules decide whenever there is an AC to compare against. An unreadable
  // AC leaves everything but a natural 1 or 20 to the DM.
  let ruled = targetAc === null ? null : resolveAttackRoll({ d20: natural, bonus, targetAc, d20Bonus, floor: d20.floor, autoCrit, critOn });
  // RULE shield (PHB "Shield": a Reaction taken when you are hit by an attack, +5 AC "including against the triggering attack"): the hit
  // is asked about only once the rules said "hit", and the roll is decided again against the armour class the reaction raised.
  let reaction: { by: string; spell: string } | undefined;
  if (ruled !== null && ruled.hit && targetAc !== null && ctx.reactToHit) {
    const answer = await ctx.reactToHit(target, { natural, total, armorClass: targetAc }, { attackerId: attacker.instance_id, attack: entry.name });
    if (answer !== null) {
      reaction = { by: target.instance_id, spell: answer.spell };
      targetAc = answer.armorClass;
      ruled = resolveAttackRoll({ d20: natural, bonus, targetAc, d20Bonus, floor: d20.floor, autoCrit, critOn });
    }
  }
  const hit = ruled ? ruled.hit : fumble ? false : natural === 20 ? true : null;
  const critical = ruled ? ruled.critical : hit === true;
  return {
    attacker,
    target,
    entry,
    delivery,
    mode,
    reasons,
    offers: d20.offers,
    natural,
    total,
    targetAc,
    cover,
    coverAc,
    hit,
    critical,
    fumble,
    autoCrit,
    damageParts: hit === true ? hitPartsFor(ctx, target, attack, natural) : null,
    roll,
    ...(reaction !== undefined ? { reaction } : {}),
  };
}

/**
 * The damage a hit deals: the entry's own, and what the weapon's magic adds by itself to this hit on this creature (#1359).
 * `natural` null asks before the die is thrown: a natural 20's damage is then left out.
 */
export function hitPartsFor(ctx: Pick<ResolutionContext, "kindOf">, target: RunCombatant, attack: AttackStructure, natural: number | null): DamagePart[] {
  if (attack.weapon === undefined || attack.weapon.extra.length === 0) return attack.hit;
  const ownType = attack.hit[0] === undefined ? null : attack.hit[0].type;
  const targetKind = ctx.kindOf === undefined ? null : ctx.kindOf(target);
  return [...attack.hit, ...automaticExtra(attack.weapon.extra, { targetKind, natural }, ownType)];
}

/**
 * The outcome after the DM overrides `hit` or `critical`: a hit the dice
 * missed still has damage to roll, and a critical is only ever a hit.
 */
export function overrideAttack(ctx: Pick<ResolutionContext, "kindOf">, outcome: AttackOutcome, over: { hit?: boolean; critical?: boolean }): AttackOutcome {
  const attack = outcome.entry.structured.attack;
  if (!attack) throw new Error(`"${outcome.entry.name}" has no structured attack`);
  const hit = over.hit !== undefined ? over.hit : outcome.hit;
  const critical = hit === true && (over.critical !== undefined ? over.critical : outcome.critical);
  return { ...outcome, hit, critical, damageParts: hit === true ? hitPartsFor(ctx, outcome.target, attack, outcome.natural) : null };
}

export interface AttackResolved {
  outcome: AttackOutcome;
  /** The damage rolled on a hit; null on a miss. */
  amounts: DamageAmount[] | null;
  damage: DamageApplied | null;
  /** The save a hit forces ("...or be paralyzed"), made by the creature that was hit. */
  rider: SaveResolved | null;
  commands: ResolutionCommand[];
  summary: Extract<ResolvedAction, { kind: "attack" }>;
}

/**
 * An attack from the roll to hit to the damage taken off, without a pause for a ruling. The target's armour class
 * must be a number (a printed AC with none leaves a hit to the DM). When the attack's hit also forces a save, the
 * creature that was hit makes it after the damage.
 */
export async function resolveAttackOn(
  base: ResolutionContext,
  input: AttackInput & { magical?: boolean },
): Promise<AttackResolved> {
  const { ctx, issued } = tracked(base);
  const { attacker, entry, target } = input;
  // A person says whether it is magical; unsaid, the weapon does.
  const magical = input.magical === undefined ? entry.structured.attack?.weapon?.magical === true : input.magical;
  const outcome = await rollToHit(ctx, input);
  if (!outcome) throw new ActionRefused(`The attack of "${entry.name}" was not rolled.`);
  if (outcome.targetAc === null) throw new ActionRefused(`${target.name}'s armour class has no number in it, so there is nothing to roll against.`);

  let amounts: DamageAmount[] | null = null;
  let damage: DamageApplied | null = null;
  if (outcome.hit === true && outcome.damageParts) {
    amounts = await rollDamageParts(ctx, {
      parts: outcome.damageParts,
      critical: outcome.critical,
      label: `${entry.name} damage vs ${target.name}`,
      senderName: attacker.name,
      silent: input.silent,
      // What the attacker's features do to the weapon's dice (Great Weapon Fighting), where the context can tell.
      diceRules: ctx.weaponDiceFor === undefined ? null : ctx.weaponDiceFor(attacker, entry),
    });
    if (!amounts) throw new ActionRefused(`The damage of "${entry.name}" was not rolled.`);
    damage = applyDamage(ctx, { target, parts: amounts, defenses: ctx.defensesFor(target), magical, critical: outcome.critical, attacker });
  }

  const rider =
    outcome.hit === true && entry.structured.save
      ? await resolveSaveOn(ctx, { attacker, entry, targets: [ctx.live(target)], magical, silent: input.silent })
      : null;

  return {
    outcome,
    amounts,
    damage,
    rider,
    commands: issued,
    summary: {
      kind: "attack",
      attackerId: attacker.instance_id,
      targetId: target.instance_id,
      action: entry.name,
      natural: outcome.natural,
      total: outcome.total,
      targetAc: outcome.targetAc,
      cover: outcome.cover,
      coverAc: outcome.coverAc,
      mode: outcome.mode,
      hit: outcome.hit === true,
      critical: outcome.critical,
      fumble: outcome.fumble,
      damage: appliedDamage(damage),
      damageTotal: damage ? damage.total : 0,
      dying: damage ? damage.dying : null,
      save: rider ? rider.summary.targets[0] ?? null : null,
      ...(outcome.reaction !== undefined ? { reaction: outcome.reaction } : {}),
    },
  };
}
