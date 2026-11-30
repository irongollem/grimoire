import type { BonusDie } from "./bonusDice.ts";
import { ALL_DICE } from "./dice.ts";
import type { DieSize } from "./dice.ts";
import type { DiceRules, RolledFaces } from "./diceRules.ts";
import type { RollPlan } from "./rollPlan.ts";

/**
 * One row of the physical-roll prompt: the faces to type for one size of die.
 * The roll's own dice (`bonus: null`) and each signed group of bonus dice are
 * rows of their own, so a bonus d20 is asked for beside the main d20, never
 * folded into it, and several bonus dice of one size are one row of inputs.
 */
export interface PromptRow {
  key: string;
  sides: DieSize;
  /** `null` for the roll's own dice; the sign of the group for bonus dice. */
  bonus: 1 | -1 | null;
  inputs: (number | null)[];
  /** What the row's option does, when it asks for extra faces ("Advantage (keep higher)"). */
  hint: string;
}

/**
 * The rows a plan asks for. Faces already typed are kept where a row survives
 * a change of plan (a ticked offer turning a d20 into two), so ticking never
 * wipes what the player has entered.
 */
export function buildPromptRows(
  rules: DiceRules,
  counts: Partial<Record<DieSize, number>>,
  plan: Pick<RollPlan, "mode" | "bonus">,
  previous: readonly PromptRow[] = [],
): PromptRow[] {
  const rows: PromptRow[] = [];
  const typed = (key: string, length: number): (number | null)[] => {
    const before = previous.find((r) => r.key === key)?.inputs ?? [];
    return Array.from({ length }, (_, i) => before[i] ?? null);
  };
  for (const sides of ALL_DICE) {
    const n = counts[sides] ?? 0;
    if (n === 0) continue;
    const needed = rules.facesNeeded(sides, n, plan.mode);
    const option = needed > n ? rules.options.find((o) => o.key === plan.mode) : undefined;
    const key = `main-${sides}`;
    rows.push({
      key,
      sides,
      bonus: null,
      inputs: typed(key, needed),
      hint: option ? `${option.label} (${option.hint})` : "",
    });
  }
  const groups = new Map<string, { die: BonusDie; n: number }>();
  for (const die of plan.bonus) {
    const key = `bonus-${die.sides}-${die.sign}`;
    const group = groups.get(key);
    if (group) group.n += 1;
    else groups.set(key, { die, n: 1 });
  }
  for (const [key, { die, n }] of groups) {
    rows.push({ key, sides: die.sides, bonus: die.sign, inputs: typed(key, n), hint: "" });
  }
  return rows;
}

function valid(sides: DieSize, v: number | null): number | null {
  if (v === null || v === undefined || Number.isNaN(v)) return null;
  if (v < 1 || v > sides) return null;
  return Math.floor(v);
}

/** Every input holds a face its die can show. */
export function rowsComplete(rows: readonly PromptRow[]): boolean {
  return rows.every((r) => r.inputs.every((v) => valid(r.sides, v) !== null));
}

/**
 * The typed faces as the rules score them. Only faces that are filled in, each
 * bonus die kept paired with its own face, so a half-filled prompt can still
 * show a running total without a face landing on the wrong die's sign.
 */
export function rowsToFaces(rows: readonly PromptRow[]): { faces: RolledFaces; bonus: BonusDie[]; bonusFaces: number[] } {
  const faces: RolledFaces = {};
  const bonus: BonusDie[] = [];
  const bonusFaces: number[] = [];
  for (const row of rows) {
    const filled = row.inputs.map((v) => valid(row.sides, v)).filter((v): v is number => v !== null);
    if (row.bonus === null) faces[row.sides] = filled;
    else
      for (const face of filled) {
        bonus.push({ sides: row.sides, sign: row.bonus });
        bonusFaces.push(face);
      }
  }
  return { faces, bonus, bonusFaces };
}
