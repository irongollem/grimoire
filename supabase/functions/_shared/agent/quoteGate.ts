// The quote gate (#1419 story 5): words in quotation marks in the narrator's own text belong to a character, and a
// character's words are made by `speak`, in that character's own model call, with its memory, knowledge,
// acquaintance and secret checks. A quoted line in narration walks round all of that. The prompt already says so and
// was not enough, so the server enforces it: this module finds the quoted speech; `turn.ts` hands the step back once
// and, if the narrator does it again, cuts the sentences that hold it.
//
// Pure: text in, text and positions out. Nothing here knows a model, a tool or a stream except `stepStream`, which
// is only a buffer.

import { OFF_PREP_SENTENCE } from "./introduce.ts";

/** What the narrator is told when its step held quoted speech. The prefix it wrote before the quote is kept. */
export const QUOTE_HANDBACK =
  "Words in quotes belong to a character: call speak and let them say it. Your text stopped before the quote; " +
  "continue from there without repeating what you wrote.";

/** Which characters open a quotation, and which close it. Single quotes and apostrophes are never quotation marks. */
const CLOSERS: Record<string, string> = { '"': '"', "“": "”", "„": "“”", "«": "»" };

/** An opening quote as far as a stream can tell: the first character that may start a span. */
const OPENER = /["“„«]/;

export interface QuotedSpan {
  /** Index of the opening quote. */
  start: number;
  /** Index just past the closing quote (the end of the text when it was never closed). */
  end: number;
  /** What is between the quotes. */
  inner: string;
}

/** Every span between an opening and a closing double quote, in order. A quote left open runs to the end of the text. A straight quote straight after a digit is a measure, not a quote. */
export function findQuotedSpans(text: string): QuotedSpan[] {
  const spans: QuotedSpan[] = [];
  let open: { at: number; closers: string } | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (open !== null) {
      if (open.closers.includes(c)) {
        spans.push({ start: open.at, end: i + 1, inner: text.slice(open.at + 1, i) });
        open = null;
      }
    } else if (c in CLOSERS && !(c === '"' && i > 0 && /\d/.test(text[i - 1]))) {
      // A straight quote right after a digit is an inch or foot mark (6", 10' 6"), not the start of a quotation.
      open = { at: i, closers: CLOSERS[c] };
    }
  }
  if (open !== null) spans.push({ start: open.at, end: text.length, inner: text.slice(open.at + 1) });
  return spans;
}

const SENTENCE_PUNCTUATION = /[.,!?…;]/;

/** Speech, not a label: four words or more, or a sentence's punctuation inside. "The Gilded Goose" is a name. */
function isSpeech(inner: string): boolean {
  if (SENTENCE_PUNCTUATION.test(inner)) return true;
  return inner.split(/\s+/).filter((w) => w !== "").length >= 4;
}

function fold(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The spans of `text` that are speech and not the player's own words handed back (the narrator may echo those). */
export function speechSpans(text: string, playerMessage: string): QuotedSpan[] {
  const said = fold(playerMessage);
  return findQuotedSpans(text).filter((span) => {
    if (!isSpeech(span.inner)) return false;
    const words = fold(span.inner);
    // The narrator's own question to the player (`introduce.ts`): a narrator that copies it with quotes is not putting words in a character's mouth, and cutting it would leave `offPrepDecision` never finding it.
    if (words === fold(OFF_PREP_SENTENCE)) return false;
    return words === "" || !said.includes(words);
  });
}

const TERMINATORS = /[.!?…]/;
const TRAILING = /["”»)\]]/;

/**
 * `text` without every sentence that holds one of `spans`. A sentence ends at . ! ? or … followed by a space or the end,
 * or at a line break; a stop inside a span does not end it, so a quoted line of several sentences goes whole, unless
 * the quote closes on a stop and a new sentence follows it.
 */
export function cutSpeech(text: string, spans: QuotedSpan[]): string {
  const kept: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = text.length;
    for (let i = start; i < text.length; i++) {
      const inside = spans.find((s) => i >= s.start && i < s.end);
      if (inside !== undefined) {
        i = inside.end - 1;
        // A quote that ends on a full stop ends the sentence when a new one starts after it (a capital, or no more text).
        let j = inside.end;
        while (j < text.length && /[ \t]/.test(text[j])) j++;
        if (TERMINATORS.test(inside.inner.trimEnd().slice(-1)) && (j >= text.length || /[\p{Lu}\n]/u.test(text[j]))) {
          end = text[j] === "\n" ? j + 1 : j;
          break;
        }
        continue;
      }
      if (text[i] === "\n") {
        end = i + 1;
        break;
      }
      if (TERMINATORS.test(text[i])) {
        let j = i + 1;
        while (j < text.length && (TERMINATORS.test(text[j]) || TRAILING.test(text[j]))) j++;
        if (j >= text.length || /\s/.test(text[j])) {
          while (j < text.length && /[ \t]/.test(text[j])) j++;
          end = j;
          break;
        }
        i = j - 1;
      }
    }
    if (!spans.some((s) => s.start < end && s.end > start)) kept.push(text.slice(start, end));
    start = end;
  }
  return kept.join("").trimEnd();
}

export interface QuoteGateInput {
  /** The opening of a campaign reads the DM's own words aloud, speech included: nothing is held to the gate. */
  exempt: boolean;
  /** What the player sent this turn: a quote of it is the narrator echoing, not inventing. */
  playerMessage: string;
}

/**
 * The narrator's text for one model step, as it reaches the browser. Streams until an opening double quote appears,
 * then holds the rest, so quoted speech is never on a screen before the gate has judged it. `holdAll` holds from the
 * first word: used after a hand-back, when a sentence has to be cut out of the whole step and cannot be taken back
 * from a screen. `release` sends what the gate decided to show.
 */
export function stepStream(send: (delta: string) => void, holdAll: boolean) {
  let sent = 0;
  let holding = holdAll;
  return {
    onText(delta: string): void {
      if (holding) return;
      const at = delta.search(OPENER);
      if (at < 0) {
        send(delta);
        sent += delta.length;
        return;
      }
      if (at > 0) {
        send(delta.slice(0, at));
        sent += at;
      }
      holding = true;
    },
    /** Sends what of `shown` (the step's text as the gate lets it stand) is not out yet. */
    release(shown: string): void {
      if (shown.length > sent) send(shown.slice(sent));
      sent = Math.max(sent, shown.length);
    },
  };
}
