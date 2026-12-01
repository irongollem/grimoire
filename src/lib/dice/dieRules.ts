import type { DieSize, RollResult } from "./dice.ts";
import type { RolledFaces } from "./diceRules.ts";

/** The die sizes a pool holds faces for, smallest first: the order `rollDice` and the systems' scoring lay a pool out in. */
const sizesOf = (faces: RolledFaces): DieSize[] => Object.keys(faces).map(Number).sort((a, b) => a - b) as DieSize[];

/**
 * A rule over some of a pool's dice, neutral to any game system (#911): "roll this die again once when it lands at or below n, and keep the new
 * face" (`rerollUpTo`) and "count a face below n as n" (`minFace`). It covers the first `count` dice of `sides` in the pool; the rest of that size are
 * rolled as they fall. Which dice the first ones are is the caller's convention (a damage roll puts the weapon's own dice first). What a system
 * gives the rule to (5e's Great Weapon Fighting) is the caller's business, not this module's.
 */
export interface DieRule {
  sides: DieSize;
  count: number;
  rerollUpTo?: number;
  minFace?: number;
}

/** A die that was rolled again: where it sits among the faces of its size, and the face it first showed. */
export interface Rerolled {
  sides: DieSize;
  index: number;
  first: number;
}

/**
 * The faces a pool is scored by under its die rules. A die inside a rule's count that shows at or below `rerollUpTo` is rolled again, once, and the new
 * face stands whatever it is (only when a `roll` is given: a typed physical roll has no die to throw, the player has already rerolled). A face below
 * `minFace` then counts as `minFace`, so the total and the shown die agree. Several rules on one die take the highest of each.
 */
export function applyDieRules(
  faces: RolledFaces,
  rules: readonly DieRule[],
  roll: ((sides: number) => number) | null,
): { faces: RolledFaces; rerolled: Rerolled[] } {
  const out: RolledFaces = {};
  const rerolled: Rerolled[] = [];
  for (const sides of sizesOf(faces)) {
    const given = faces[sides];
    if (given === undefined) continue;
    out[sides] = given.map((face, index) => {
      const covering = rules.filter((r) => r.sides === sides && index < r.count);
      const rerollUpTo = Math.max(0, ...covering.map((r) => r.rerollUpTo ?? 0));
      const minFace = Math.max(0, ...covering.map((r) => r.minFace ?? 0));
      let shown = face;
      if (roll !== null && face <= rerollUpTo) {
        shown = roll(sides);
        rerolled.push({ sides, index, first: face });
      }
      return shown < minFace ? minFace : shown;
    });
  }
  return { faces: out, rerolled };
}

/**
 * Puts each die that was rolled again back into a scored roll's breakdown, its first face struck out (`dropped`) right after the face that replaced it,
 * so the chat shows what happened. The total is untouched: a dropped die is never summed. `faces` are the faces the roll was scored with.
 */
export function showRerolls(result: RollResult, faces: RolledFaces, rerolled: readonly Rerolled[]): RollResult {
  if (rerolled.length === 0) return result;
  const start = (sides: DieSize): number => sizesOf(faces).filter((s) => s < sides).reduce((n, s) => n + (faces[s]?.length ?? 0), 0);
  const breakdown = [...result.breakdown];
  // From the back, so an insertion never moves a position still to come.
  for (const r of [...rerolled].sort((a, b) => start(b.sides) + b.index - (start(a.sides) + a.index))) {
    breakdown.splice(start(r.sides) + r.index + 1, 0, { val: r.first, dropped: true });
  }
  return { ...result, breakdown };
}
