import { createRng } from "../rng";
import type { InventedName, NameKind } from "./types";

const START = "^";
const END = "$";
const WORD_ATTEMPTS = 60;
const NAME_ATTEMPTS = 40;

/** A character chain: what may follow each run of `order` characters. */
export interface Chain {
  order: number;
  next: Map<string, string[]>;
}

/** The chain order to train with: 3 once there are 150 words to learn from, else 2. */
export function orderFor(wordCount: number): number {
  return wordCount >= 150 ? 3 : 2;
}

/** Learns a character Markov chain of the given order from words, with start and end markers. */
export function trainChain(words: readonly string[], order: number): Chain {
  const next = new Map<string, string[]>();
  for (const raw of words) {
    const padded = START.repeat(order) + raw.toLowerCase() + END;
    for (let i = order; i < padded.length; i++) {
      const ctx = padded.slice(i - order, i);
      const list = next.get(ctx);
      if (list) list.push(padded[i]);
      else next.set(ctx, [padded[i]]);
    }
  }
  return { order, next };
}

/** Walks the chain to one new word of min..max letters; null when no attempt lands in bounds. */
export function inventWord(
  chain: Chain,
  rng: () => number,
  bounds: { min: number; max: number } = { min: 3, max: 12 },
): string | null {
  for (let attempt = 0; attempt < WORD_ATTEMPTS; attempt++) {
    let ctx = START.repeat(chain.order);
    let word = "";
    while (word.length <= bounds.max) {
      const options = chain.next.get(ctx);
      if (!options) break;
      const ch = options[Math.floor(rng() * options.length)];
      if (ch === END) {
        if (word.length >= bounds.min) return word;
        break;
      }
      word += ch;
      ctx = (ctx + ch).slice(-chain.order);
    }
  }
  return null;
}

/** Invents names with the chain: each word is new (not in the training set), the name is not in `avoid`, unique in the batch; fewer than asked when the chain runs dry. */
export function buildInvented(opts: {
  training: readonly string[];
  kind: NameKind;
  count: number;
  seed: number;
  avoid?: ReadonlySet<string>;
}): InventedName[] {
  const known = new Set(opts.training.map((w) => w.toLowerCase()));
  if (known.size === 0 || opts.count <= 0) return [];
  const chain = trainChain([...known], orderFor(known.size));
  const rng = createRng(opts.seed);
  const wordsPerName = opts.kind === "both" ? 2 : 1;
  const seen = new Set<string>();
  const out: InventedName[] = [];
  for (let attempt = 0; attempt < opts.count * NAME_ATTEMPTS && out.length < opts.count; attempt++) {
    const words: string[] = [];
    for (let w = 0; w < wordsPerName; w++) {
      const word = inventWord(chain, rng);
      if (word === null || known.has(word)) break;
      words.push(word);
    }
    if (words.length < wordsPerName) continue;
    const text = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
    const key = text.toLowerCase();
    if (seen.has(key) || opts.avoid?.has(key)) continue;
    seen.add(key);
    out.push({ engine: "invented", text, words });
  }
  return out;
}
