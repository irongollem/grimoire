import type { LocationSummary } from "@/types/location.types";

export interface LocationMatch {
  loc: LocationSummary;
  /** Only the description or notes matched, so the row has to say why it is there. */
  textOnly: boolean;
}

export interface LocationMatchQuery {
  /** The one term the whole list is matched against (`chooseMatchTerm`). */
  term: string;
  /** A location type, or "all". */
  type: string;
  /** Ids whose description or notes contain `term`, answered by the database. */
  textIds: ReadonlySet<string>;
}

/** A letter or digit continues a word; an apostrophe does too when it follows
 *  one, so "Bob's" holds no word "s" but "'Teapot'" holds the word "teapot". */
const WORD_CHAR = /[\p{L}\p{N}]/u;
const APOSTROPHE = /['’]/u;

function startsWord(name: string, at: number): boolean {
  const before = name.charAt(at - 1);
  if (APOSTROPHE.test(before)) return !WORD_CHAR.test(name.charAt(at - 2));
  return !WORD_CHAR.test(before);
}

function startsALaterWord(name: string, term: string): boolean {
  for (let at = name.indexOf(term, 1); at !== -1; at = name.indexOf(term, at + 1)) {
    if (startsWord(name, at)) return true;
  }
  return false;
}

const TAG_TIER = 4;
const TEXT_TIER = 5;

/** Lower is a better answer; null is no match at all. */
function matchTier(loc: LocationSummary, term: string, textIds: ReadonlySet<string>): number | null {
  const name = loc.name.toLowerCase();
  if (name === term) return 0;
  if (name.startsWith(term)) return 1;
  if (startsALaterWord(name, term)) return 2;
  if (name.includes(term)) return 3;
  if (loc.tags.some((tag) => tag.toLowerCase().includes(term))) return TAG_TIER;
  return textIds.has(loc.id) ? TEXT_TIER : null;
}

/**
 * The Atlas search results: name matches first (exact, start of the name, start
 * of a later word, anywhere in it), then tags, then places that only mention the
 * term in their text. A to Z inside a tier, and A to Z altogether with no term.
 */
export function rankLocationMatches(
  locations: readonly LocationSummary[],
  { term, type, textIds }: LocationMatchQuery,
): LocationMatch[] {
  const needle = term.trim().toLowerCase();
  const ranked: Array<{ loc: LocationSummary; tier: number }> = [];
  for (const loc of locations) {
    if (type !== "all" && loc.location_type !== type) continue;
    const tier = needle ? matchTier(loc, needle, textIds) : 0;
    if (tier !== null) ranked.push({ loc, tier });
  }
  ranked.sort((a, b) => a.tier - b.tier || a.loc.name.localeCompare(b.loc.name));
  return ranked.map(({ loc, tier }) => ({ loc, textOnly: tier === TEXT_TIER }));
}
