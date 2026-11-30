import type { RollMode } from "../dice/rollMode.ts";
import {
  composeAc,
  composeAttacks,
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
  dedupeBySource,
  holds,
  matchesD20,
  sourceKey,
  type Defenses,
} from "./compose.ts";
import { collectEffects } from "./collect.ts";
import type { D20Roll, PassiveEffect, Resolved, SenseKind, Sourced, Unlock } from "./effects.types.ts";
import type { EngineContext, EngineSubject, SizeCategory } from "./subject.types.ts";

/**
 * The only place a number is answered (#911): each resolver collects the creature's effects, keeps the ones that apply
 * here and now, hands them to the composition for its phase, and returns the value with the effects that moved it.
 * Pure, and the same module in the browser and in the edge functions.
 */

/** The creature's own effects that hold right now, whichever way they point except `against`. */
function own(subject: EngineSubject, ctx: EngineContext): Sourced[] {
  return collectEffects(subject, ctx).filter((s) => s.effect.side !== "against" && holds(s.effect.when, subject, ctx.ruleset));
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
  const against = target
    ? collectEffects(target, ctx).filter((s) => s.effect.side === "against" && holds(s.effect.when, target, ctx.ruleset))
    : [];
  const candidates = [...own(subject, ctx), ...against].filter(isD20);
  const accepted = (ctx.accepted === undefined ? [] : ctx.accepted).filter(isD20);
  const taken = new Set(accepted.map(sourceKey));
  const applies = [
    ...candidates.filter((s) => matchesD20(s.effect.test, test)),
    ...(ctx.situation === undefined ? [] : ctx.situation).filter((s) => isD20(s) && matchesD20(s.effect.test, test)),
    ...accepted,
  ];
  const offers = dedupeBySource(candidates.filter((s) => !matchesD20(s.effect.test, test) && matchesD20(s.effect.test, test, "wildcard") && !taken.has(sourceKey(s))));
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

export function resolveAc(subject: EngineSubject, ctx: EngineContext): Resolved<number> {
  return composeAc(own(subject, ctx), subject);
}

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
  return composeCritRange(own(subject, ctx));
}

/** Whether something the creature holds switches this on (a disguise), and what does. */
export function has(unlock: Unlock, subject: EngineSubject, ctx: EngineContext): Resolved<boolean> {
  const reasons = own(subject, ctx).filter((s) => s.effect.kind === "unlocks" && s.effect.system === unlock);
  return { value: reasons.length > 0, reasons };
}

export function resolveHpMax(subject: EngineSubject, ctx: EngineContext): Resolved<number> {
  return composeHpMax(own(subject, ctx), subject);
}

/**
 * Whether a hit on `ctx.target` is automatically critical: the target's `against` effects, within their distance.
 * The attacker is `subject`; only the roll's `within_five_feet` is read from it.
 */
export function resolveAutoCrit(_attacker: EngineSubject, ctx: EngineContext): Resolved<boolean> {
  const target = ctx.target;
  if (!target) return { value: false, reasons: [] };
  const against = collectEffects(target, ctx).filter((s) => s.effect.side === "against" && holds(s.effect.when, target, ctx.ruleset));
  const within = ctx.test?.roll === "attack" ? ctx.test.within_five_feet : undefined;
  return composeAutoCrit(against, within);
}
