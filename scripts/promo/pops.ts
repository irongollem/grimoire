/**
 * Word pops: key words that appear big over a shot as they are spoken. The timing is pure arithmetic, so it needs
 * no network and no speech model: the voiced stretches of the take (found with ffmpeg's silencedetect) are shared
 * out over the narration's words by their letters, and a pop starts where its word does. That is an estimate, not
 * a transcript: it lands within a word or so, which is enough for a word that stays up for 0.9 s.
 */
import type { Pop } from "./types";

/** How long a pop stays up. */
export const POP_LENGTH = 0.9;
/** How long a pop takes to scale in. */
export const POP_IN = 0.12;
/** Two pops closer than this would show as one flicker. */
const MIN_GAP = 0.3;

export interface Span {
  from: number;
  to: number;
}

export interface PlannedPop {
  word: string;
  /** Its place in the shot's `pops`, which names its card (the plan is in time order, `pops` in the order written). */
  index: number;
  /** Seconds into the shot. */
  start: number;
  end: number;
}

/** A word as it is compared: lower case, letters, digits and apostrophes only. */
export function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/[’]/g, "'").replace(/[^\p{L}\p{N}']/gu, "");
}

function tokens(narration: string): string[] {
  return narration.split(/\s+/).map(normalizeWord).filter((w) => w !== "");
}

/** Throws for a pop that cannot be timed or drawn: no word, a word the narration never says and no `at`, or a negative `at`. */
export function validatePops(shotId: string, narration: string, pops: Pop[]): void {
  const words = tokens(narration);
  for (const pop of pops) {
    if (normalizeWord(pop.word) === "") throw new Error(`Shot ${shotId}: a pop has no word.`);
    if (pop.at !== undefined && !(pop.at >= 0)) throw new Error(`Shot ${shotId}: the pop "${pop.word}" has an at of ${pop.at} s.`);
    if (pop.at === undefined && !words.includes(normalizeWord(pop.word))) {
      throw new Error(`Shot ${shotId}: the pop "${pop.word}" is not in the narration, so it needs an \`at\`.`);
    }
  }
}

/**
 * The voiced stretches of a take from an ffmpeg silencedetect log, in seconds: everything between the silences.
 * A log with no silence at all is one span over the whole take, and so is a take that is silent throughout (a dead
 * mic): the words are then spread over the whole take rather than over nothing.
 */
export function voicedSpans(log: string, duration: number): Span[] {
  const starts = [...log.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, Number(m[1])));
  const ends = [...log.matchAll(/silence_end: (-?[\d.]+)/g)].map((m) => Number(m[1]));
  const spans: Span[] = [];
  let cursor = 0;
  starts.forEach((start, i) => {
    if (start - cursor > 0.05) spans.push({ from: cursor, to: start });
    // A silence that runs to the end of the take logs no end.
    cursor = ends[i] ?? duration;
  });
  if (duration - cursor > 0.05) spans.push({ from: cursor, to: duration });
  return spans.length > 0 ? spans : [{ from: 0, to: duration }];
}

/** The time in the take at which `fraction` (0 to 1) of its voiced time has gone by. */
function atVoicedFraction(spans: Span[], fraction: number): number {
  const total = spans.reduce((sum, s) => sum + (s.to - s.from), 0);
  let left = fraction * total;
  for (const s of spans) {
    const len = s.to - s.from;
    if (left < len) return s.from + left;
    left -= len;
  }
  return spans[spans.length - 1].to;
}

/**
 * When each pop shows, in seconds into the shot. `lead` is where the take starts in the shot, `voiced` the take's
 * voiced stretches, never empty (null when there is no take: only pops with an `at` can then be placed, the rest are skipped
 * and named in `skipped`). `length` is the shot's length: a pop never runs past the cut.
 */
export function planPops(opts: { narration: string; pops: Pop[]; voiced: Span[] | null; lead: number; length: number }): { planned: PlannedPop[]; skipped: string[] } {
  const { narration, pops, voiced, lead, length } = opts;
  validatePops("pop", narration, pops);
  const words = tokens(narration);
  const weight = words.map((w) => Math.max(1, w.length));
  const totalWeight = weight.reduce((a, b) => a + b, 0);
  const before = weight.map((_, i) => weight.slice(0, i).reduce((a, b) => a + b, 0));
  const used = new Set<number>();
  const skipped: string[] = [];
  const starts: { word: string; start: number; index: number }[] = [];
  for (const [index, pop] of pops.entries()) {
    if (pop.at !== undefined) {
      starts.push({ word: pop.word, start: pop.at, index });
      continue;
    }
    if (voiced === null) {
      skipped.push(pop.word);
      continue;
    }
    const target = normalizeWord(pop.word);
    // The same word popped twice takes the next time the narration says it.
    const at = words.findIndex((w, i) => w === target && !used.has(i));
    if (at === -1) throw new Error(`The pop "${pop.word}" is used more often than the narration says it.`);
    used.add(at);
    starts.push({ word: pop.word, start: lead + atVoicedFraction(voiced, before[at] / totalWeight), index });
  }
  starts.sort((a, b) => a.start - b.start);
  const planned = starts.map((p, i) => {
    if (p.start >= length) throw new Error(`The pop "${p.word}" starts at ${p.start.toFixed(2)} s, after the shot ends at ${length.toFixed(2)} s.`);
    const next = starts[i + 1];
    if (next !== undefined && next.start - p.start < MIN_GAP) {
      throw new Error(`The pops "${p.word}" and "${next.word}" start ${(next.start - p.start).toFixed(2)} s apart: give one an \`at\`, or drop one.`);
    }
    return { word: p.word, index: p.index, start: p.start, end: Math.min(p.start + POP_LENGTH, length, next?.start ?? Infinity) };
  });
  return { planned, skipped };
}
