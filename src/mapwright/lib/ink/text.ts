/*
 * How a name is cut up for lettering (#1456). Text is split by grapheme, never by UTF-16 unit, so an initial with
 * a combining accent or an emoji sequence stays whole; scripts that join or run right to left are never laid
 * code point by code point, because a glyph on its own loses its shaping.
 */

/*
 * Cut by rule, not by the runtime's Intl.Segmenter: the ICU of one browser and another may split an edge case
 * differently, and a map must letter the same everywhere (lib/determinism.test.ts). A cluster is a base letter
 * with the marks, variation selectors, skin tones and tag characters that follow it, a zero-width-joined base
 * (an emoji sequence), or a pair of regional indicators (a flag). Hangul syllables made of loose jamo are not
 * joined; nothing here lays them.
 */
const CLUSTER =
  /[\u{1F1E6}-\u{1F1FF}]{2}|\P{M}(?:\p{M}|[\u{1F3FB}-\u{1F3FF}]|[\u{E0020}-\u{E007F}]|\u200D\P{M})*|\p{M}+/gsu;

/** The user-perceived characters of `text`. */
export function graphemes(text: string): string[] {
  return text.match(CLUSTER) ?? [];
}

/** The first grapheme, or "" for no text. */
export function firstGrapheme(text: string): string {
  return graphemes(text)[0] ?? "";
}

/** Scripts whose letters join or run right to left, or reshape by their neighbours: laid as whole words. */
const SHAPED =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;
const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

export function needsWholeRun(text: string): boolean {
  return SHAPED.test(text);
}

export function runsRightToLeft(text: string): boolean {
  return RIGHT_TO_LEFT.test(text);
}

/** Words with the space that follows each, so a centred word sits where the run puts it. */
export function wordsOf(text: string): string[] {
  return text.match(/\S+\s*/gu) ?? [];
}

const SCRIPTS = [
  "Cyrillic", "Greek", "Han", "Hiragana", "Katakana", "Hangul", "Arabic", "Hebrew", "Devanagari", "Bengali", "Thai",
  "Armenian", "Georgian", "Tamil", "Telugu", "Kannada", "Malayalam", "Gujarati", "Gurmukhi", "Sinhala", "Lao", "Khmer",
  "Myanmar", "Tibetan", "Ethiopic",
];
const SCRIPT_TESTS = SCRIPTS.map((name) => [name, new RegExp(`\\p{Script=${name}}`, "u")] as const);

/** "U+0100-02BA,U+0304" as [from, to] pairs. */
export function parseRanges(ranges: string): [number, number][] {
  return ranges.split(",").map((part) => {
    const [from, to = from] = part.replace(/U\+/g, "").split("-");
    return [parseInt(from, 16), parseInt(to, 16)];
  });
}

/** The scripts in `texts` with a letter that none of `covered` can draw, sorted. */
export function uncoveredScripts(texts: readonly string[], covered: readonly [number, number][]): string[] {
  const missing = new Set<string>();
  for (const text of texts) {
    for (const ch of text) {
      const code = ch.codePointAt(0) ?? 0;
      if (covered.some(([from, to]) => code >= from && code <= to)) continue;
      const found = SCRIPT_TESTS.find(([, test]) => test.test(ch));
      if (found) missing.add(found[0]);
    }
  }
  return [...missing].sort();
}
