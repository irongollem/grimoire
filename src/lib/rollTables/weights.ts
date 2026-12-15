/**
 * Weighted roll tables (#1449): a table with no die, where an entry's `weight`
 * is its share. Pure, and shared with the edge functions, so relative imports
 * only and its own structural types.
 */

export const MAX_TOTAL_WEIGHT = 9999;

export type DieNotation = "1d4" | "1d6" | "1d8" | "1d10" | "1d12" | "1d20" | "1d100";

const DIE_FACES = [4, 6, 8, 10, 12, 20, 100] as const;

interface Weighted {
  label: string;
  weight?: number;
}

interface Ranged {
  min: number;
  max: number;
  weight?: number;
}

/** An entry with no usable weight still counts once. */
export function weightOf(entry: { weight?: number }): number {
  const w = entry.weight;
  return w !== undefined && Number.isInteger(w) && w >= 1 ? w : 1;
}

export function totalWeight(entries: readonly { weight?: number }[]): number {
  return entries.reduce((sum, e) => sum + weightOf(e), 0);
}

function contiguous<E extends Ranged>(entries: readonly E[], widths: readonly number[], cap: number): E[] {
  let end = 0;
  return entries.map((e, i) => {
    const start = end + 1;
    end += widths[i];
    return { ...e, min: Math.min(start, cap), max: Math.min(end, cap) };
  });
}

/** `min`/`max` as cumulative shares, 1 to the total weight. */
export function rangesFromWeights<E extends Ranged>(entries: readonly E[]): E[] {
  return contiguous(entries, entries.map(weightOf), Number.POSITIVE_INFINITY);
}

/** Each entry weighs as much as its range is wide: a die table turned weighted. */
export function rolledAsWeights<E extends Ranged>(entries: readonly E[]): E[] {
  return entries.map((e) => ({ ...e, weight: Math.max(1, e.max - e.min + 1) }));
}

/**
 * A weighted table turned back into a die table: the smallest die with a face
 * for the total weight (d100 at most), shared out in proportion by largest
 * remainder, every entry keeping at least one face. Past 100 entries there are
 * not enough faces, and the ranges stop at 100.
 */
export function rolledAsRanges<E extends Ranged>(entries: readonly E[]): { dice: DieNotation; entries: E[] } {
  const weights = entries.map(weightOf);
  const total = weights.reduce((a, b) => a + b, 0);
  const die = DIE_FACES.find((faces) => faces >= total) ?? 100;

  const faces = weights.map((w) => Math.max(1, Math.floor((w * die) / total)));
  let left = die - faces.reduce((a, b) => a + b, 0);
  const byRemainder = weights
    .map((w, i) => ({ i, share: w * die }))
    // One raised to the minimum already has more than its share.
    .filter(({ share }) => share >= total)
    .sort((a, b) => (b.share % total) - (a.share % total));
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    faces[i] += 1;
    left -= 1;
  }
  // The minimum of one face can overfill the die: the widest ranges give it back.
  while (left < 0) {
    const widest = faces.reduce((best, f, i) => (f > faces[best] ? i : best), 0);
    if (faces[widest] <= 1) break;
    faces[widest] -= 1;
    left += 1;
  }
  return { dice: `1d${die}`, entries: contiguous(entries, faces, die) };
}

/**
 * The die and entries to snapshot into a table question. A question is one roll
 * on a plain ranged list, so "roll twice" entries are left out and what remains
 * is laid end to end. `dice` is null when nothing remains to ask about.
 */
export function questionShape<E extends Ranged & { roll_twice?: boolean }>(table: {
  dice: string | null;
  entries: readonly E[];
}): { dice: string | null; entries: E[] } {
  const kept = table.entries.filter((e) => !e.roll_twice);
  if (table.dice !== null && kept.length === table.entries.length) {
    return { dice: table.dice, entries: kept };
  }
  const entries = rangesFromWeights(table.dice === null ? kept : rolledAsWeights(kept));
  return { dice: entries.length ? `1d${totalWeight(entries)}` : null, entries };
}

/** Why a weighted table cannot be saved, or null. */
export function validateWeights(entries: readonly Weighted[]): string | null {
  for (const e of entries) {
    if (e.weight !== undefined && (!Number.isInteger(e.weight) || e.weight < 1)) {
      return `Entry "${e.label || "(unnamed)"}" needs a whole-number weight of 1 or more.`;
    }
  }
  const total = totalWeight(entries);
  if (total > MAX_TOTAL_WEIGHT) return `The weights add up to ${total}. The most a table can hold is ${MAX_TOTAL_WEIGHT}.`;
  return null;
}
