import type { BuiltWord, NameCulture, NameKind, NamePatternId, NamePart } from "./types";

/** S is one Start part; C is a Start part followed by an End part, joined without a separator. */
type WordShape = "S" | "C";

/** Each pattern's words, in order. */
export const PATTERN_SHAPES: Readonly<Record<NamePatternId, readonly WordShape[]>> = {
  family: ["C"],
  given_short: ["S"],
  given_compound: ["C"],
  given_family: ["S", "C"],
  compound_given_family: ["C", "C"],
  compound_given_house: ["C", "S"],
};

/** The kind of name each pattern produces. */
export const PATTERN_KIND: Readonly<Record<NamePatternId, NameKind>> = {
  family: "family",
  given_short: "given",
  given_compound: "given",
  given_family: "both",
  compound_given_family: "both",
  compound_given_house: "both",
};

/** Uppercases the first letter of a word and leaves the rest as written. */
export function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** The one place a name's text is built from its parts: words joined by a space, parts inside a word joined bare. */
export function renderName(words: readonly BuiltWord[]): string {
  return words.map((w) => capitalise(w.parts.map((p) => p.text).join(""))).join(" ");
}

/** True when the culture has the parts to build every word of the pattern. */
export function canBuild(culture: NameCulture, pattern: NamePatternId): boolean {
  const hasStart = culture.parts.some((p) => p.slot === "start");
  const hasEnd = culture.parts.some((p) => p.slot === "end");
  return PATTERN_SHAPES[pattern].every((shape) => (shape === "S" ? hasStart : hasStart && hasEnd));
}

/** What a build asks for: a Kind chip's value, or "full" (the NPC die's ask: a two-word name wherever the culture has one). */
export type NameAsk = NameKind | "full";

/**
 * The patterns a culture offers for what is asked and can build. "both" is every buildable pattern, mixed (one-word and
 * two-word names together, as the Name card's Both shows); "given" and "family" keep their own kinds; "full" keeps only
 * the two-word patterns. A kind the culture has no pattern for falls back to every buildable pattern.
 */
export function patternsFor(culture: NameCulture, ask: NameAsk): NamePatternId[] {
  const buildable = culture.patterns.filter((p) => canBuild(culture, p));
  if (ask === "both") return buildable;
  const wanted: NameKind = ask === "full" ? "both" : ask;
  const ofKind = buildable.filter((p) => PATTERN_KIND[p] === wanted);
  return ofKind.length > 0 ? ofKind : buildable;
}

/** The parts of a culture that fit a slot. */
export function partsOfSlot(culture: NameCulture, slot: NamePart["slot"]): NamePart[] {
  return culture.parts.filter((p) => p.slot === slot);
}
