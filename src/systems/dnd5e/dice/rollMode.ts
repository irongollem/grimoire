import type { DieSize } from "../../../lib/dice/dice.ts";
import type { RollModeKey } from "../../../lib/dice/diceRules.ts";

/** 5e roll modes: advantage / disadvantage apply to a single d20. */
export type RollMode = "normal" | "advantage" | "disadvantage";

/** Reads an option key as a 5e mode; a key 5e does not offer is a normal roll. */
export function toRollMode(key: RollModeKey): RollMode {
  return key === "advantage" || key === "disadvantage" ? key : "normal";
}

/**
 * Decide the one roll mode from every source's, per 5e RAW: any advantage and
 * any disadvantage cancel to a straight roll, however many of each. Takes all
 * the sources at once and never a running result, because a pairwise fold lets
 * a third source flip a roll that the first two had already cancelled.
 */
export function decideMode(modes: readonly RollModeKey[]): RollMode {
  const adv = modes.includes("advantage");
  const dis = modes.includes("disadvantage");
  if (adv && dis) return "normal";
  if (adv) return "advantage";
  if (dis) return "disadvantage";
  return "normal";
}

/**
 * 5e ties Advantage/Disadvantage specifically to the d20: it is how ability
 * checks, saving throws and attack rolls resolve, and no other die is
 * described that way in the rules. "Roll two d6 and keep the higher" for a
 * damage die is a house rule, not RAW — offering the toggle on every die in
 * this row would imply a mechanic the game doesn't have. So only d20 gets it.
 */
export function advantageAppliesTo(sides: DieSize): boolean {
  return sides === 20;
}

/** The label tag for a mode: " (Adv)", " (Dis)" or nothing. */
export function modeSuffix(mode: RollModeKey): " (Adv)" | " (Dis)" | "" {
  return mode === "advantage" ? " (Adv)" : mode === "disadvantage" ? " (Dis)" : "";
}

/** The label with its "(Adv)" / "(Dis)" tag swapped for the mode actually rolled. */
export function withModeTag(label: string, mode: RollModeKey): string {
  const bare = label.replace(/ \((Adv|Dis)\)$/, "");
  return `${bare}${modeSuffix(mode)}`;
}

/** One sentence on how the sources of advantage and disadvantage combined, for a roll card. */
export function explainModes(modes: readonly RollModeKey[]): string {
  const adv = modes.includes("advantage");
  const dis = modes.includes("disadvantage");
  if (adv && dis) return "Advantage and disadvantage cancel: the first die stands.";
  if (adv) return "Advantage: the higher die counts.";
  if (dis) return "Disadvantage: the lower die counts.";
  return "";
}
