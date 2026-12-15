import { ALL_DICE } from "./dice.ts";
import type { DieResult, DieSize } from "./dice.ts";

/**
 * One die rolled beside the main pool and added after it with its sign
 * (Bardic Inspiration "1d6", Bane "-1d4"). Kept apart from the pool's `counts`
 * so a bonus d20 is never mistaken for the roll's own d20, and so a system's
 * option rules (5e: a lone d20 takes advantage) look at the pool alone.
 */
/** A type alias, not an interface, so a `Thrown` carrying it stays assignable to the stored `Json` of a chat message. */
export type BonusDie = {
  sides: DieSize;
  sign: 1 | -1;
};

/** A whole word of letters only: a label ("fire") is never dice notation, as in `parseExpression`. */
const LABEL_WORD = /\b[a-z]+\b/gi;
const DICE_TOKEN = /^(\d+)d(\d+)$/i;

/** What a list of bonus terms came to: dice to roll, a flat part, and the terms that could not be used. */
export interface ParsedBonus {
  dice: BonusDie[];
  flat: number;
  /** Terms left out because they cannot be rolled here (a d7, a malformed term). The caller reports them. */
  unreadable: string[];
}

/**
 * Reads bonus terms into dice and a flat part. It accepts everything
 * `parseExpression` accepts (which is what the `isDice` check on a homebrew
 * feature's `dice` is): "1d4", "1d4+1", "2d6+1d4+3", "22 (3d8+9)", "2d6 fire",
 * a flat "3". A leading sign negates the whole term, as a boon's does
 * ("-1d4+1" is minus both); inside it a sign belongs to the token it precedes,
 * so "2d6-1d4" subtracts the d4 (`parseExpression` adds it, which is why this
 * reads the notation itself).
 *
 * It never throws: a roll must not break because one term is odd. A term that
 * cannot be used (a die size nothing rolls, or text that is not dice) is
 * returned in `unreadable` and contributes nothing.
 */
export function parseBonusDice(terms: readonly string[]): ParsedBonus {
  const dice: BonusDie[] = [];
  const unreadable: string[] = [];
  let flat = 0;
  for (const term of terms) {
    const read = readTerm(term);
    if (read === null) {
      unreadable.push(term);
      continue;
    }
    dice.push(...read.dice);
    flat += read.flat;
    unreadable.push(...read.unrolled);
  }
  return { dice: sortBonusDice(dice), flat, unreadable };
}

function readTerm(term: string): { dice: BonusDie[]; flat: number; unrolled: string[] } | null {
  let s = term.trim();
  const paren = /\(([^)]+)\)/.exec(s);
  if (paren) s = paren[1].trim();
  // A label only trails the notation it names ("2d6 fire", "2d6 force + 1d6 fire"). Words that leave two numbers
  // side by side, or a number with nothing before it but a word ("advantage on 20 rolls"), are prose, not dice:
  // stripping them would fuse "1d4 or 20" into "1d420" or read "+2 to hit on 5" as 25.
  const pieces = s.split(LABEL_WORD);
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i].trim();
    if (/\d\s+\d/.test(piece)) return null;
    if (i > 0 && piece !== "" && !/^[+-]/.test(piece)) return null;
  }
  s = pieces.join("").replace(/\s+/g, "");
  const outer: 1 | -1 = s.startsWith("-") ? -1 : 1;
  s = s.replace(/^[+-]/, "");
  if (!s) return null;
  const dice: BonusDie[] = [];
  const unrolled: string[] = [];
  let flat = 0;
  for (const token of s.split(/(?=[+-])/)) {
    const inner: 1 | -1 = token.startsWith("-") ? -1 : 1;
    const clean = token.replace(/^[+-]/, "");
    const sign = (outer * inner) as 1 | -1;
    const m = DICE_TOKEN.exec(clean);
    if (m) {
      const count = Number(m[1]);
      const sides = Number(m[2]);
      if (sides < 2 || count < 1) return null;
      if (!ALL_DICE.includes(sides as DieSize)) {
        unrolled.push(`${count}d${sides}`);
        continue;
      }
      for (let i = 0; i < count; i++) dice.push({ sides: sides as DieSize, sign });
    } else if (/^\d+$/.test(clean)) {
      flat += sign * Number(clean);
    } else {
      return null;
    }
  }
  return { dice, flat, unrolled };
}

/** Smallest die first, adding before subtracting: the order a prompt asks for faces in. */
export function sortBonusDice(dice: readonly BonusDie[]): BonusDie[] {
  return [...dice].sort((a, b) => a.sides - b.sides || b.sign - a.sign);
}

/** "+1d4-2d6": bonus dice grouped, for a roll's label. */
export function formatBonusDice(dice: readonly BonusDie[]): string {
  const groups = new Map<string, number>();
  for (const d of sortBonusDice(dice)) {
    const key = `${d.sign === -1 ? "-" : "+"}d${d.sides}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return [...groups].map(([key, n]) => `${key[0]}${n}${key.slice(1)}`).join("");
}

/**
 * Scores bonus faces, each die paired with its face by position. A die with no
 * face yet is skipped, so a half-typed physical roll still shows a total.
 * Values carry their sign: a -1d4 showing 3 is a `-3` in the breakdown.
 */
export function scoreBonusDice(
  dice: readonly BonusDie[],
  faces: readonly number[],
): { sum: number; breakdown: DieResult[] } {
  const breakdown: DieResult[] = [];
  let sum = 0;
  dice.forEach((die, i) => {
    const face = faces[i];
    if (face === undefined) return;
    const val = die.sign * face;
    breakdown.push({ val, dropped: false });
    sum += val;
  });
  return { sum, breakdown };
}
