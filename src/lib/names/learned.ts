import { buildNames } from "./meaningful";
import type { NameCulture } from "./types";

/** The fewest names a DM must give before the chain learns from them instead of from the culture. */
export const MIN_LEARNED_NAMES = 12;

/** How many compound names are built to enrich a culture's training set. */
const CULTURE_SAMPLE = 80;
const CULTURE_SAMPLE_SEED = 1449;

function words(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}]/gu, "").toLowerCase())
    .filter((w) => w.length >= 3);
}

/** Training words for a culture: its parts' texts plus 80 fixed-seed compound names (half family, half given), lowercased. */
export function trainingFromCulture(culture: NameCulture): string[] {
  const built = [
    ...buildNames(culture, { kind: "family", count: CULTURE_SAMPLE / 2, seed: CULTURE_SAMPLE_SEED }),
    ...buildNames(culture, { kind: "given", count: CULTURE_SAMPLE / 2, seed: CULTURE_SAMPLE_SEED + 1 }),
  ];
  const all = [...culture.parts.map((p) => p.text), ...built.map((n) => n.text)].flatMap(words);
  return [...new Set(all)];
}

/** Training words from names a DM supplied: split on whitespace, punctuation stripped, lowercased, short words dropped, deduplicated. */
export function trainingFromNames(names: readonly string[]): string[] {
  return [...new Set(names.flatMap(words))];
}

/** Judges a DM's pasted names: ok once there are at least MIN_LEARNED_NAMES, else the caller falls back to the culture and says so. */
export function learnFrom(names: readonly string[]): { ok: boolean; count: number; training: string[] } {
  return { ok: names.length >= MIN_LEARNED_NAMES, count: names.length, training: trainingFromNames(names) };
}
