import type { RollMode } from "../dice/rollMode.ts";
import {
  composeAc,
  composeAttacks,
  composeAbilityScores,
  composeAutoCrit,
  composeBonus,
  composeCarrySize,
  composeCritRange,
  composeDefenses,
  composeFloor,
  composeHpMax,
  composeMode,
  composeSenses,
  composeSpeed,
  composeSpeedStopped,
  awaitsWorn,
  dedupeBySource,
  holds,
  matchesD20,
  sourceKey,
  type AcComposition,
  type Defenses,
} from "./compose.ts";
import { collectEffects } from "./collect.ts";
import { conditionEffects } from "./conditionEffects.ts";
import type { AbilityKey, D20Roll, PassiveEffect, Resolved, SenseKind, Sourced, Unlock } from "./effects.types.ts";
import type { EngineCondition, EngineContext, EngineSubject, SizeCategory } from "./subject.types.ts";

/**
 * The only place a number is answered (#911): each resolver collects the creature's effects, keeps the ones that apply
 * here and now, hands them to the composition for its phase, and returns the value with the effects that moved it.
 * Pure, and the same module in the browser and in the edge functions.
 */

/** A condition held with no level is at its first. */
function levelOf(condition: Pick<EngineCondition, "level">): number {
  return condition.level === undefined ? 1 : condition.level;
}

/**
 * Everything a creature carries that applies right now, worked out once: its restrictions first (gear it may not count is taken off
 * the subject, so a creature whose body armour is forbidden counts as wearing none for every `when`), then the effects whose `when`
 * holds for that subject, then what a held `condition` effect puts on the bearer (Draw In: Prone), once and without recursion.
 */
function prepared(subject: EngineSubject, ctx: Pick<EngineContext, "ruleset">): { subject: EngineSubject; effects: Sourced[]; restricted: { armor: Sourced | null; shield: Sourced | null } } {
  const all = collectEffects(subject, ctx);
  const restrictions = all.filter((s) => s.effect.kind === "armor_restriction" && s.effect.side !== "against" && holds(s.effect.when, subject, ctx.ruleset));
  const forbidding = (gear: "light" | "medium" | "heavy" | "shield") => restrictions.find((s) => s.effect.kind === "armor_restriction" && s.effect.forbids.includes(gear)) ?? null;
  const armorBy = subject.armor === "none" ? null : forbidding(subject.armor);
  const shieldBy = subject.shield === null ? null : forbidding("shield");
  const effective: EngineSubject = { ...subject, ...(armorBy ? { armor: "none" as const, wornArmor: null } : {}), ...(shieldBy ? { shield: null } : {}) };
  const held = all.filter((s) => holds(s.effect.when, effective, ctx.ruleset));
  const imposed = new Map<string, EngineCondition>();
  for (const s of held) {
    if (s.effect.kind !== "condition" || s.effect.side === "against") continue;
    const { name, level } = s.effect;
    const stored = subject.conditions.find((c) => c.name === name);
    if (stored !== undefined) {
      // The same condition twice is one condition at its higher level (a rule's Exhaustion 3 over a stored Exhaustion 1), so the
      // question is asked again with it raised. It cannot be raised twice by the same effect, so this ends.
      if (level !== undefined && levelOf(stored) < level) {
        return prepared({ ...subject, conditions: subject.conditions.map((c) => (c === stored ? { ...c, level } : c)) }, ctx);
      }
      continue;
    }
    const already = imposed.get(name);
    if (already !== undefined && levelOf(already) >= levelOf({ level })) continue;
    imposed.set(name, { name, ...(level === undefined ? {} : { level }) });
  }
  const fromImposed = conditionEffects([...imposed.values()], ctx.ruleset).filter((s) => holds(s.effect.when, effective, ctx.ruleset));
  return { subject: effective, effects: [...held, ...fromImposed], restricted: { armor: armorBy, shield: shieldBy } };
}

/** The creature's own effects that hold right now, whichever way they point except `against`. */
function own(subject: EngineSubject, ctx: EngineContext): Sourced[] {
  return prepared(subject, ctx).effects.filter((s) => s.effect.side !== "against");
}

/** The creature's own effects that wait on what it wears, which is not known: offered, never applied. */
function awaitingWorn(subject: EngineSubject, ctx: Pick<EngineContext, "ruleset">): Sourced[] {
  return collectEffects(subject, ctx).filter((s) => s.effect.side !== "against" && awaitsWorn(s.effect.when, subject, ctx.ruleset));
}

/** The effects a creature has that apply to rolls made against it. */
function againstOf(subject: EngineSubject, ctx: Pick<EngineContext, "ruleset">): Sourced[] {
  return prepared(subject, ctx).effects.filter((s) => s.effect.side === "against");
}

export interface D20Result {
  mode: RollMode;
  bonus: number;
  /** Dice added to the roll (Bless), listed as expressions. */
  dice: string[];
  /** A natural roll below this counts as this. */
  floor: number | null;
  /**
   * Effects that would apply if a part of the roll the caller did not state were known: a save asked without what it
   * resists, an attack without its delivery, a check without whether it is proficient. "Apply when known, offer
   * otherwise": the person can accept one (`withOffers`). A part that is stated and different never offers, and a
   * toggle on the creature is always known, so it is never offered.
   */
  offers: Sourced[];
}

/** A d20 answer with every effect that moved it: the number a caller adds, and why. */
export type D20Answer = D20Result & { reasons: Sourced[] };

type D20Effect = Extract<PassiveEffect, { kind: "d20_mode" | "d20_bonus" | "d20_floor" }>;
const isD20 = (s: Sourced): s is Sourced & { effect: D20Effect } => s.effect.kind === "d20_mode" || s.effect.kind === "d20_bonus" || s.effect.kind === "d20_floor";

/**
 * A d20 Test: the bearer's own effects, the `against` effects of `ctx.target`, the facts of the roll (`ctx.situation`)
 * and any offers the person accepted (`ctx.accepted`), composed once. A roll the bearer makes is judged by its own
 * effects; an attack is also judged by what the target is suffering.
 */
export function resolveD20(subject: EngineSubject, ctx: EngineContext & { test: D20Roll }): Resolved<D20Result> {
  const { test } = ctx;
  const target = ctx.target;
  const against = target ? againstOf(target, ctx) : [];
  const candidates = [...own(subject, ctx), ...against].filter(isD20);
  const accepted = (ctx.accepted === undefined ? [] : ctx.accepted).filter(isD20);
  const taken = new Set(accepted.map(sourceKey));
  // One source's effect counts once however many ways it arrived (own, situation, accepted twice); two different effects of one source both count.
  const applies = dedupeBySource([
    ...candidates.filter((s) => matchesD20(s.effect.test, test)),
    ...(ctx.situation === undefined ? [] : ctx.situation).filter((s) => isD20(s) && matchesD20(s.effect.test, test)),
    ...accepted,
  ]);
  // An effect that waits on worn gear nobody has stated is offered whenever it would otherwise cover the roll (wildcard match).
  const waiting = awaitingWorn(subject, ctx).filter(isD20).filter((s) => matchesD20(s.effect.test, test, "wildcard"));
  // A fact the caller cannot know (`ctx.offerable`) is offered when the roll it is about is this one.
  const offerable = (ctx.offerable === undefined ? [] : ctx.offerable).filter((s) => isD20(s) && matchesD20(s.effect.test, test));
  const offers = dedupeBySource([...candidates.filter((s) => !matchesD20(s.effect.test, test) && matchesD20(s.effect.test, test, "wildcard")), ...waiting, ...offerable].filter((s) => !taken.has(sourceKey(s))));
  const { mode, reasons: modeReasons } = composeMode(applies);
  // An amount is the BEARER's: a bonus the target's `against` effect gives (an ability modifier, its proficiency) is worked out
  // from the target, not from the creature rolling.
  const ownApplies = applies.filter((s) => s.effect.side !== "against");
  const theirs = applies.filter((s) => s.effect.side === "against");
  const mine = composeBonus(ownApplies, subject);
  const their = target === undefined ? { bonus: 0, dice: [] as string[], reasons: [] as Sourced[] } : composeBonus(theirs, target);
  const bonus = mine.bonus + their.bonus;
  const dice = [...mine.dice, ...their.dice];
  const bonusReasons = [...mine.reasons, ...their.reasons];
  const { floor, reasons: floorReasons } = composeFloor(applies);
  return { value: { mode, bonus, dice, floor, offers }, reasons: [...modeReasons, ...bonusReasons, ...floorReasons] };
}

/** `resolveD20` flattened to what a caller keeps: the result with its reasons beside it. */
export function askD20(subject: EngineSubject, ctx: EngineContext & { test: D20Roll }): D20Answer {
  const { value, reasons } = resolveD20(subject, ctx);
  return { ...value, reasons };
}

/** The same question once the person has accepted some of its offers: they join the one composition. */
export function withOffers(subject: EngineSubject, ctx: EngineContext & { test: D20Roll }, accepted: readonly Sourced[]): D20Answer {
  return askD20(subject, { ...ctx, accepted: [...(ctx.accepted === undefined ? [] : ctx.accepted), ...accepted] });
}

/** Armor Class with its breakdown (`composeAc`): the only place a creature's AC is put together. */
export function resolveAc(subject: EngineSubject, ctx: EngineContext): AcResolution {
  const ready = prepared(subject, ctx);
  return { ...composeAc(ready.effects.filter((s) => s.effect.side !== "against"), ready.subject), restricted: ready.restricted };
}

/** An AC with the restriction (if any) that kept worn body armour or a shield from counting, for the note that says why. */
export type AcResolution = AcComposition & { restricted: { armor: Sourced | null; shield: Sourced | null } };

export function resolveSpeed(subject: EngineSubject, ctx: EngineContext): Resolved<number> {
  return composeSpeed(own(subject, ctx), subject, ctx.movement ?? "walk");
}

/** Whether a condition stops this movement outright (a speed cap of 0), and which. */
export function speedIsStopped(subject: EngineSubject, ctx: EngineContext): Resolved<boolean> {
  return composeSpeedStopped(own(subject, ctx), subject, ctx.movement ?? "walk");
}

export function resolveDefenses(subject: EngineSubject, ctx: EngineContext): Resolved<Defenses> {
  return composeDefenses(own(subject, ctx));
}

export function resolveSenses(subject: EngineSubject, ctx: EngineContext): Resolved<Partial<Record<SenseKind, number>>> {
  return composeSenses(own(subject, ctx), subject.senses);
}

export function resolveCarrySize(subject: EngineSubject, ctx: EngineContext): Resolved<SizeCategory> {
  return composeCarrySize(own(subject, ctx), subject.size);
}

export function resolveAttacksPerAction(subject: EngineSubject, ctx: EngineContext): Resolved<number> {
  return composeAttacks(own(subject, ctx), subject, subject.attacksPerAction ?? 1, ctx.attacksWith);
}

export function resolveCritRange(subject: EngineSubject, ctx: EngineContext): Resolved<number> {
  return composeCritRange(own(subject, ctx), ctx.attackWith);
}

/**
 * Whether the creature adds its ability modifier to the damage of the off-hand attack of two-weapon fighting (the Two-Weapon Fighting style): any
 * `offhand_damage` effect it holds that applies. Without one, the modifier is added only when negative (PHB 2014 "Two-Weapon Fighting").
 */
export function resolveOffhandAbilityDamage(subject: EngineSubject, ctx: EngineContext): Resolved<boolean> {
  const reasons = own(subject, ctx).filter((s) => s.effect.kind === "offhand_damage");
  return { value: reasons.length > 0, reasons };
}

/** Whether something the creature holds switches this on (a disguise), and what does. */
export function has(unlock: Unlock, subject: EngineSubject, ctx: EngineContext): Resolved<boolean> {
  const reasons = own(subject, ctx).filter((s) => s.effect.kind === "unlocks" && s.effect.system === unlock);
  return { value: reasons.length > 0, reasons };
}

/** The hit point maximum from the stored `base`: what its rules add, then what multiplies it. */
export function resolveHpMax(subject: EngineSubject, ctx: EngineContext, base: number): Resolved<number> {
  return composeHpMax(own(subject, ctx), subject, base);
}

/**
 * The six scores from the `stored` ones: what the given effects set or raise (Amulet of Health, a Belt of Giant Strength),
 * each with the effects that moved it. `subject` answers each effect's `when`; `stored` is what it is built from, not read from it.
 */
export function resolveAbilityScores(stored: Readonly<Record<AbilityKey, number>>, effects: readonly Sourced[], subject: EngineSubject, ctx: Pick<EngineContext, "ruleset">): Record<AbilityKey, Resolved<number>> {
  return composeAbilityScores(stored, effects, subject, ctx.ruleset);
}

/**
 * Whether a hit on `ctx.target' is automatically critical: the target's `against` effects, within their distance.
 * The attacker is `subject`; only the roll's `within_five_feet` is read from it.
 */
export function resolveAutoCrit(_attacker: EngineSubject, ctx: EngineContext): Resolved<boolean> {
  const target = ctx.target;
  if (!target) return { value: false, reasons: [] };
  const against = againstOf(target, ctx);
  const within = ctx.test?.roll === "attack" ? ctx.test.within_five_feet : undefined;
  return composeAutoCrit(against, within);
}
