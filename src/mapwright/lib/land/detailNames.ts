/*
 * The names of the region's hamlets. A hamlet's name is a function of its cell and the seed alone, never of the window
 * it is seen in, so it does not change as the view pans or narrows; and no two cells of any window share one, so a
 * view never shows the same village twice. The second is made, not hoped for: the cell index `cx + STRIDE * cy` is
 * different for every two cells of a window (a window is under STRIDE cells across, and under NAMES / STRIDE deep),
 * and a bijection of the index (an offset by the seed, then odd multiplications and shifts of the bits, all
 * reversible) turns the index into a name without ever joining two. A name that a settlement of the base land
 * already bears becomes "Old" that name, which no other hamlet can have.
 */
import { hash32, stage } from "@/mapwright/lib/hash";
import { ENDINGS, STEMS } from "@/mapwright/lib/land/names";
import type { Seed } from "@/mapwright/public/types";

const NAME = stage("land.hamlet.name");

const EXTRA_STEMS = ["Pen", "Rye", "Lin", "Gor", "Ket", "Bar", "Yar", "Mill"] as const;
const EXTRA_ENDINGS = [
  "mere", "worth", "field", "dale", "ing", "bridge", "cott", "shaw", "burn", "moor", "hurst", "stow", "wold", "fold", "minster", "barrow",
] as const;
const HAMLET_STEMS = [...STEMS, ...EXTRA_STEMS];
const HAMLET_ENDINGS = [...ENDINGS, ...EXTRA_ENDINGS];
/** Titles before a name: the plain name is the first form. */
const FORMS = ["", "Little ", "Upper ", "Nether "] as const;
const OLD = "Old ";

const PAIRS = HAMLET_STEMS.length * HAMLET_ENDINGS.length;
/** Every name there is: the forms times the stem and ending pairs. A power of two, so the bit mixing is a bijection. */
export const NAMES = FORMS.length * PAIRS;
/** Cells between one row of the index and the next: more than any window is wide, in cells. */
export const STRIDE = 64;

const MASK = NAMES - 1;
const ODD_A = 2749;
const ODD_B = 1357;
const SHIFT_A = 5;
const SHIFT_B = 7;

/** The index of a cell, wrapped into `0..NAMES - 1` (a remainder that is never negative). */
function indexOf(cx: number, cy: number): number {
  return (((cx + STRIDE * cy) % NAMES) + NAMES) % NAMES;
}

/** A bijection of `0..NAMES - 1` that depends on the seed. */
function scramble(index: number, seed: Seed): number {
  let v = (index + (hash32(seed, NAME, 0, 0) & MASK)) & MASK;
  v = (v * ODD_A) & MASK;
  v ^= v >>> SHIFT_A;
  v = (v * ODD_B) & MASK;
  v ^= v >>> SHIFT_B;
  return v;
}

/** The name of the nth of every name there is, for the seed. */
export function nameAt(n: number): string {
  const form = Math.floor(n / PAIRS);
  const pair = n % PAIRS;
  const stem = pair % HAMLET_STEMS.length;
  const ending = (pair - stem) / HAMLET_STEMS.length;
  return FORMS[form] + HAMLET_STEMS[stem] + HAMLET_ENDINGS[ending];
}

/** The name of the hamlet of cell (`cx`, `cy`), clear of every name in `taken` (the base land's settlements). */
export function hamletName(seed: Seed, cx: number, cy: number, taken: ReadonlySet<string>): string {
  const name = nameAt(scramble(indexOf(cx, cy), seed));
  return taken.has(name) ? OLD + name : name;
}
