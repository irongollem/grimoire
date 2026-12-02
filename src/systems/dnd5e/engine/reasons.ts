import type { RollMode } from "../dice/rollMode.ts";
import type { PassiveEffect, Sourced } from "./effects.types.ts";

/**
 * Why a d20 came out as it did, as the sentences the DM reads (#911 wave 4). Pure; the same words in the browser and in
 * the edge functions.
 */

/** The effect's own label: a condition or feature by name, a roll's own fact as it was authored; a roll against the bearer says so. */
function labelOf(s: Sourced): string {
  const { effect, source } = s;
  const theirs = effect.side === "against" ? `target ${source.label}` : source.label;
  if ((effect.kind === "d20_mode" || effect.kind === "d20_bonus") && effect.test.roll === "attack" && effect.side === "against") {
    if (effect.test.within_five_feet === true) return `${theirs} within 5 ft`;
    if (effect.test.within_five_feet === false) return `${theirs} beyond 5 ft`;
  }
  return theirs;
}

const ABILITY_NAMES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" } as const;

/** What an `ability_score` effect does, as it reads beside a number: "Constitution at least 19", "+2 Strength (max 22)". Empty for any other kind. */
export function abilityScoreReading(effect: PassiveEffect): string {
  if (effect.kind !== "ability_score") return "";
  const name = ABILITY_NAMES[effect.ability];
  if (effect.op === "at_least") return `${name} at least ${effect.value}`;
  return `+${effect.value} ${name}${effect.max === undefined ? "" : ` (max ${effect.max})`}`;
}

const signed = (n: number): string => (n < 0 ? `${n}` : `+${n}`);

/**
 * One sentence per reason, each source once: "Poisoned", "target Prone within 5 ft", "Exhaustion 2 -4", "Bless +1d4",
 * "Reliable Talent (natural 10 at least)". An effect on the creature a roll is made against reads "target <name>", so the
 * DM sees whose it is. `mode` is the mode the reasons composed to: when it is "normal" and some of them are advantage and
 * some disadvantage, each says which way it pointed ("(advantage)"), so a roll that came out straight shows what cancelled.
 */
export function reasonLabels(reasons: readonly Sourced[], mode?: RollMode): string[] {
  const cancelled =
    mode === "normal" &&
    reasons.some((s) => s.effect.kind === "d20_mode" && s.effect.mode === "advantage") &&
    reasons.some((s) => s.effect.kind === "d20_mode" && s.effect.mode === "disadvantage");
  const out: string[] = [];
  for (const s of reasons) {
    const { effect } = s;
    let label = labelOf(s);
    if (effect.kind === "d20_mode") {
      if (cancelled) label = `${label} (${effect.mode})`;
    } else if (effect.kind === "d20_bonus") {
      const flats = effect.add.every((a) => a.kind === "flat") ? effect.add.reduce((sum, a) => sum + (a.kind === "flat" ? a.value : 0), 0) : null;
      if (flats !== null && flats !== 0) label = `${label} ${signed(flats)}`;
      if (effect.dice !== undefined) label = `${label} ${effect.dice.startsWith("-") ? "" : "+"}${effect.dice}`;
    } else if (effect.kind === "d20_floor") {
      label = `${label} (natural ${effect.min_die} at least)`;
    } else if (effect.kind === "ability_score") {
      label = `${label} (${abilityScoreReading(effect)})`;
    } else {
      continue;
    }
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

/** One line per source, an advantage or disadvantage named by its direction: "Disadvantage: Poisoned", "Bless +1d4". For a reader who is not shown the mode beside it. */
export function reasonLines(reasons: readonly Sourced[]): string[] {
  const out: string[] = [];
  for (const s of reasons) {
    for (const label of reasonLabels([s])) {
      const line = s.effect.kind === "d20_mode" ? `${s.effect.mode === "advantage" ? "Advantage" : "Disadvantage"}: ${label}` : label;
      if (!out.includes(line)) out.push(line);
    }
  }
  return out;
}

/** The dice a roll adds, each with the source it came from, in the order `D20Result.dice` lists them. */
export function labelledDice(reasons: readonly Sourced[]): { name: string; dice: string }[] {
  const out: { name: string; dice: string }[] = [];
  for (const { effect, source } of reasons) {
    if (effect.kind === "d20_bonus" && effect.dice !== undefined) out.push({ name: source.label, dice: effect.dice });
  }
  return out;
}

/**
 * The mode each source of a roll gives, one entry per `d20_mode` effect, undecided: a roll with one advantage and two
 * disadvantages lists all three. A caller that still has a choice to add (the player's pick) composes it with these once,
 * where `D20Result.mode` is only what was decided without it.
 */
export function sourceModes(reasons: readonly Sourced[]): RollMode[] {
  const out: RollMode[] = [];
  for (const { effect } of reasons) if (effect.kind === "d20_mode") out.push(effect.mode);
  return out;
}
