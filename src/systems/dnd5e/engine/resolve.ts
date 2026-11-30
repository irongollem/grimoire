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
  holds,
  matchesD20,
  type Defenses,
} from "./compose.ts";
import { collectEffects } from "./collect.ts";
import type { D20Roll, Resolved, SenseKind, Sourced, Unlock } from "./effects.types.ts";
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
}

/**
 * A d20 Test: the bearer's own effects plus the `against` effects of `ctx.target`. A roll the bearer makes is judged
 * by its own effects; an attack is also judged by what the target is suffering.
 */
export function resolveD20(subject: EngineSubject, ctx: EngineContext & { test: D20Roll }): Resolved<D20Result> {
  const { test } = ctx;
  const target = ctx.target;
  const against = target
    ? collectEffects(target, ctx).filter((s) => s.effect.side === "against" && holds(s.effect.when, target, ctx.ruleset))
    : [];
  const applies = [...own(subject, ctx), ...against].filter((s) => {
    const e = s.effect;
    return (e.kind === "d20_mode" || e.kind === "d20_bonus" || e.kind === "d20_floor") && matchesD20(e.test, test);
  });
  const { mode, reasons: modeReasons } = composeMode(applies);
  const { bonus, dice, reasons: bonusReasons } = composeBonus(applies, subject);
  const { floor, reasons: floorReasons } = composeFloor(applies);
  return { value: { mode, bonus, dice, floor }, reasons: [...modeReasons, ...bonusReasons, ...floorReasons] };
}

export function resolveAc(subject: EngineSubject, ctx: EngineContext): Resolved<number> {
  return composeAc(own(subject, ctx), subject);
}

export function resolveSpeed(subject: EngineSubject, ctx: EngineContext): Resolved<number> {
  return composeSpeed(own(subject, ctx), subject, ctx.movement ?? "walk");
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
