import { createRng } from "../rng";
import { partsOfSlot, patternsFor, type NameAsk, PATTERN_SHAPES, renderName } from "./patterns";
import type { BuiltName, BuiltWord, NameCulture, NamePart, PartsName } from "./types";

const ATTEMPTS_PER_NAME = 40;

function pick<T>(items: readonly T[], rng: () => number): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

/** Builds names from a culture's parts: unique in the batch, none in `avoid` (lowercase full names), fewer than asked when the culture runs dry. */
export function buildNames(
  culture: NameCulture,
  opts: { kind: NameAsk; count: number; seed: number; avoid?: ReadonlySet<string> },
): PartsName[] {
  const patterns = patternsFor(culture, opts.kind);
  if (patterns.length === 0 || opts.count <= 0) return [];
  const starts = partsOfSlot(culture, "start");
  const ends = partsOfSlot(culture, "end");
  const rng = createRng(opts.seed);
  const seen = new Set<string>();
  const out: PartsName[] = [];
  for (let attempt = 0; attempt < opts.count * ATTEMPTS_PER_NAME && out.length < opts.count; attempt++) {
    const pattern = pick(patterns, rng);
    const words: BuiltWord[] = PATTERN_SHAPES[pattern].map((shape) => ({
      parts: shape === "S" ? [pick(starts, rng)] : [pick(starts, rng), pick(ends, rng)],
    }));
    const text = renderName(words);
    const key = text.toLowerCase();
    if (seen.has(key) || opts.avoid?.has(key)) continue;
    seen.add(key);
    out.push({ engine: "parts", text, pattern, words });
  }
  return out;
}

/** Replaces one part of a built name with another part of the same slot and a different text; returns the name unchanged when none fits or every result is in `avoid`. */
export function swapPart(
  name: BuiltName,
  culture: NameCulture,
  at: { word: number; part: number },
  seed: number,
  avoid?: ReadonlySet<string>,
): BuiltName {
  if (name.engine !== "parts") return name;
  const current = name.words[at.word]?.parts[at.part];
  if (!current) return name;
  const options = partsOfSlot(culture, current.slot).filter((p) => p.text !== current.text);
  const rebuild = (replacement: NamePart): PartsName => {
    const words = name.words.map((w, wi) => ({
      parts: wi === at.word ? w.parts.map((p, pi) => (pi === at.part ? replacement : p)) : [...w.parts],
    }));
    return { ...name, words, text: renderName(words) };
  };
  const usable = options.filter((p) => !avoid?.has(rebuild(p).text.toLowerCase()));
  if (usable.length === 0) return name;
  return rebuild(pick(usable, createRng(seed)));
}
