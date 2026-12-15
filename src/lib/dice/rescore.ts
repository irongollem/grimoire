import { ALL_DICE } from "./dice.ts";
import type { DieResult, DieSize } from "./dice.ts";
import { NORMAL_ROLL, type DiceRules, type RolledFaces, type RollModeKey, type Thrown } from "./diceRules.ts";

/**
 * Scoring a thrown roll again under another roll option (#1437 t11): a DM
 * corrects an advantage the table forgot. Neutral: the system's `DiceRules`
 * decides what an option does. `applies` is a roll option key, or `NORMAL_ROLL`
 * for a straight roll. Die rules (rerolls, minimum face) are damage-only and a damage roll is never corrected, so a rescore never
 * meets one: `thrown.faces` already holds what stood after them. Dice are append-only: faces already thrown stay in
 * `thrown.faces` whatever a rescore reads of them.
 */

export interface Rescored {
  label: string;
  total: number;
  modifier: number;
  breakdown: DieResult[];
  isCrit: boolean;
  isFumble: boolean;
  critNeedsHit?: true;
  thrown: Thrown;
}

function modesAfter(thrown: Thrown, applies: RollModeKey): RollModeKey[] {
  return applies === NORMAL_ROLL ? [] : [...thrown.modes, applies];
}

function decide(rules: DiceRules, modes: readonly RollModeKey[]): RollModeKey {
  return modes.length === 0 ? NORMAL_ROLL : rules.combine(modes);
}

/** Dice and how many faces the pool needs under `mode`. */
function needed(rules: DiceRules, thrown: Thrown, mode: RollModeKey): [DieSize, number][] {
  return ALL_DICE.filter((s) => (thrown.counts[s] ?? 0) > 0).map((s) => [s, rules.facesNeeded(s, thrown.counts[s] ?? 0, mode)]);
}

/** Whether rescoring under `applies` needs a die not yet thrown. */
export function needsNewDie(rules: DiceRules, thrown: Thrown, applies: RollModeKey): boolean {
  const mode = decide(rules, modesAfter(thrown, applies));
  return needed(rules, thrown, mode).some(([sides, n]) => (thrown.faces[sides]?.length ?? 0) < n);
}

/**
 * Whether `applies` would change the score of this pool: the decided option
 * differs from the one the roll stands on, and it either needs another die or
 * reads differently for this pool. An advantage on a card that already holds
 * advantage and disadvantage cancels to the same straight roll: no change.
 */
export function optionChangesPool(rules: DiceRules, thrown: Thrown, applies: RollModeKey): boolean {
  const now = decide(rules, thrown.modes);
  const next = decide(rules, modesAfter(thrown, applies));
  const nextNeeded = needed(rules, thrown, next);
  const facesDiffer = needed(rules, thrown, now).some(([, n], i) => n !== nextNeeded[i]?.[1]);
  return facesDiffer || rules.tagLabel("x", now, thrown.counts) !== rules.tagLabel("x", next, thrown.counts);
}

/**
 * Scores the thrown faces again under `applies`. Starts from the natural faces
 * (never from a shown breakdown, where a floor has overwritten a die), reads
 * the first faces the new option needs, throws any missing ones through
 * `throwDie` and appends them, and shows the unread faces as dropped.
 */
export function rescore(
  rules: DiceRules,
  thrown: Thrown,
  modifier: number,
  label: string,
  applies: RollModeKey,
  throwDie: (sides: number) => number,
): Rescored {
  const modes = modesAfter(thrown, applies);
  const mode = decide(rules, modes);
  const all: RolledFaces = {};
  const used: RolledFaces = {};
  const unused: DieResult[] = [];
  for (const [sides, n] of needed(rules, thrown, mode)) {
    const stored = [...(thrown.faces[sides] ?? [])];
    while (stored.length < n) stored.push(throwDie(sides));
    all[sides] = stored;
    used[sides] = stored.slice(0, n);
    for (const val of stored.slice(n)) unused.push({ val, dropped: true });
  }
  const scored = rules.score(thrown.counts, modifier, mode, used, {
    bonus: thrown.bonus,
    bonusFaces: thrown.bonusFaces,
    floor: thrown.floor,
    critFrom: thrown.critFrom,
  });
  return {
    label: rules.tagLabel(label, mode, thrown.counts),
    total: scored.total,
    modifier: scored.modifier,
    breakdown: [...scored.breakdown, ...unused],
    isCrit: scored.isCrit,
    isFumble: scored.isFumble,
    ...(scored.critNeedsHit ? { critNeedsHit: true as const } : {}),
    thrown: { ...thrown, faces: all, modes },
  };
}
