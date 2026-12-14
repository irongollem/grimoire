import type { BonusDie } from "./bonusDice.ts";
import { ALL_DICE, rollDie } from "./dice.ts";
import type { DieSize, RollResult } from "./dice.ts";
import { applyDieRules, showRerolls, type DieRule } from "./dieRules.ts";

/**
 * The contract a game system's dice rules fill (#934). The neutral dice
 * surfaces (the dice tray, the chat roller, the quick-dice widget, the
 * physical-roll prompt, `usePromptedRoll`, the roll-option picker) know only
 * this; which system fills it is decided in one place, `@/systems/registry`.
 *
 * A system may offer roll options, such as 5e's advantage and disadvantage.
 * `NORMAL_ROLL` is the roll with no option, which every system has.
 */
export const NORMAL_ROLL = "normal";

/** `NORMAL_ROLL` or one of the active system's `RollOption` keys. */
export type RollModeKey = string;

/** Faces per die size, as rolled or as typed in from a physical roll. */
export type RolledFaces = Partial<Record<DieSize, number[]>>;

/**
 * What a roll carries beside its pool: dice added after it, and a floor under
 * the natural die (5e Reliable Talent: a d20 below 10 counts as 10). Neutral
 * on purpose: a floor is a concept any system can have; what it applies to is
 * the system's `score`.
 */
export interface RollExtras {
  bonus?: readonly BonusDie[];
  /** One face per bonus die, in the same order. */
  bonusFaces?: readonly number[];
  floor?: number | null;
  /**
   * The lowest face of the roll's d20 that counts as a critical (5e: 20, or 19 for a Champion or a keen blade). Omitted: the
   * system's own top face. A system that has no critical range ignores it.
   */
  critFrom?: number;
  /** Rules over some of the pool's dice (reroll a low die, count a low die as higher): see `DieRule`. A digital roll applies them, rolling again where they say. */
  dieRules?: readonly DieRule[];
}

/**
 * A thing a roll may take if the player says it applies ("apply when known,
 * offer otherwise", #911): shown as a tick before the roll, and folded in when
 * ticked. Only what it changes is set.
 */
export interface RollOffer {
  id: string;
  /** What it is and what it does: "Brave: advantage against being frightened". */
  label: string;
  /** A roll option it adds, as one more source for the system to combine. */
  mode?: RollModeKey;
  modifier?: number;
  /** One bonus die term: "1d4", "-1d4". */
  dice?: string;
  floor?: number;
}

export interface RollOption {
  key: RollModeKey;
  /** "Advantage" */
  label: string;
  /** The short form for a segmented control: "Adv". */
  short: string;
  /** What the option does, for the physical-roll prompt: "keep higher". */
  hint: string;
  /** How the option reads in colour: a help or a hindrance. */
  tone: "success" | "danger";
}

/**
 * What a roll threw, kept beside its score so a roll can be scored again (a DM
 * corrects an advantage the table forgot, #1437 t11). Dice are append-only: a
 * face once thrown stays, and a rescore only reads more or fewer of them.
 */
export type Thrown = {
  counts: Partial<Record<DieSize, number>>;
  /** The natural faces after die rules (rerolls and minimum face), before a floor, in throw order. */
  faces: RolledFaces;
  /** Every source's option, undecided; the rules combine them. */
  modes: RollModeKey[];
  bonus?: BonusDie[];
  bonusFaces?: number[];
  floor?: number | null;
  critFrom?: number;
};

export interface DiceRules {
  /** Options shown beside Normal, in display order. Empty when the system has none. */
  options: readonly RollOption[];
  /** Whether a roll option changes a roll of this die alone (5e: only a d20). */
  optionAppliesTo(sides: DieSize): boolean;
  /** How many faces a pool needs rolled or typed in (5e: a lone d20 with advantage takes two). */
  facesNeeded(sides: DieSize, count: number, mode: RollModeKey): number;
  /** Scores faces already rolled: total, breakdown, label, and the system's crit and fumble. */
  score(
    counts: Partial<Record<DieSize, number>>,
    modifier: number,
    mode: RollModeKey,
    faces: RolledFaces,
    extras?: RollExtras,
  ): RollResult;
  /** Merges the options every source asked for, none decided yet, into the one that applies (5e: any of each cancels). */
  combine(modes: readonly RollModeKey[]): RollModeKey;
  /** Swaps a label's option tag for the option actually rolled, untagged where the option does nothing to this pool. */
  tagLabel(label: string, mode: RollModeKey, counts: Partial<Record<DieSize, number>>): string;
  /** One short sentence on how these sources combined, for a roll card; empty when there is nothing to explain. */
  explain(modes: readonly RollModeKey[]): string;
}

/** A digital roll under a system's rules (pure, no sound): rolls the faces it needs, then scores them. */
export function rollWithRules(
  rules: DiceRules,
  counts: Partial<Record<DieSize, number>>,
  modifier: number,
  mode: RollModeKey,
  /** The die source. Defaults to the browser's `Math.random`; the server passes a CSPRNG die (#1204). */
  roll: (sides: number) => number = rollDie,
  extras: Pick<RollExtras, "bonus" | "floor" | "critFrom" | "dieRules"> & {
    /** Every source's option, undecided, kept on the result so the roll can be rescored. Omitted: just `mode`. */
    modes?: readonly RollModeKey[];
  } = {},
): RollResult {
  const thrown: RolledFaces = {};
  for (const sides of ALL_DICE) {
    const n = counts[sides] ?? 0;
    if (n > 0) thrown[sides] = Array.from({ length: rules.facesNeeded(sides, n, mode) }, () => roll(sides));
  }
  // A die inside a die rule's count is rolled again where the rule says; the shown dice and the total are scored from the faces that stand.
  const { faces, rerolled } = applyDieRules(thrown, extras.dieRules ?? [], roll);
  const bonusFaces = (extras.bonus ?? []).map((die) => roll(die.sides));
  const scored = showRerolls(rules.score(counts, modifier, mode, faces, { ...extras, bonusFaces }), faces, rerolled);
  const kept: Thrown = {
    counts: { ...counts },
    faces: Object.fromEntries(Object.entries(faces).map(([sides, list]) => [sides, [...list]])),
    modes: [...(extras.modes ?? (mode === NORMAL_ROLL ? [] : [mode]))],
    ...(extras.bonus !== undefined && extras.bonus.length > 0 ? { bonus: [...extras.bonus], bonusFaces } : {}),
    ...(extras.floor !== undefined ? { floor: extras.floor } : {}),
    ...(extras.critFrom !== undefined ? { critFrom: extras.critFrom } : {}),
  };
  return { ...scored, thrown: kept };
}

/** A choice in a roll-option control: one of the system's options, or Normal (`tone: null`). */
export interface RollChoice {
  key: RollModeKey;
  label: string;
  short: string;
  tone: RollOption["tone"] | null;
}

/**
 * The choices a roll-option control shows, in reading order: the hindrances,
 * then Normal, then the helps (5e: Disadvantage / Normal / Advantage). Empty
 * when the system offers no options, so a control can hide itself.
 */
export function rollChoices(rules: DiceRules): RollChoice[] {
  if (rules.options.length === 0) return [];
  const normal: RollChoice = { key: NORMAL_ROLL, label: "Normal", short: "Normal", tone: null };
  const of = (tone: RollOption["tone"]) => rules.options.filter((o) => o.tone === tone);
  return [...of("danger"), normal, ...of("success")];
}
