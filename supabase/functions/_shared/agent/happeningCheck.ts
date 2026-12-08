/**
 * The happening check (#1021): what the narrator hands a character as `happening` holds only what that character
 * perceives right now.
 *
 * A character decides its words from its own record and what happens in front of it (`speak.ts`). In the blind test
 * of 3 Dec 2026 the narrator kept writing the character's inner life into `happening` ("Honeycomb knows Chicory has
 * been her companion for years", "she remembers the debt"): the character then answered from the narrator's idea of
 * it, not its own memories, and a secret the narrator held could reach a character it was never given to. So each
 * sentence is judged before the call, and one that tells the character what it remembers, knows, feels or wants, or
 * that states a campaign secret, is left out.
 *
 * Pure except for the injected judge. The caller decides what a failed judgment means (the speak call gets the text whole).
 */

import { noulOf, type JudgeRequest, type JudgeResult, type NoulQuestion } from "../typesafe.ts";
import { CANON_STATES_MIN, MAX_SECRETS_CHECKED, STATEMENT_MAX_CHARS } from "./canonCheck.ts";
import { MAX_SENTENCE_CHARS, MAX_SENTENCES_JUDGED, splitSentences } from "./narrationCheck.ts";

/**
 * Where a sentence counts as something the character perceives. Measured on 3 Dec 2026 (jev-latest) on 30 sentences
 * written in the narrator's style (the blind test kept no `happening` inputs, only one quoted in its notes): the 15
 * that tell a character its memories, beliefs, feelings or plans scored 0.03 to 0.18; the 15 it could sense scored
 * 0.30 to 0.97, the lowest "Chicory has just said she will walk into the workshop with you". The line sits low in
 * that gap: leaving out what a character should hear does more harm than letting one inner sentence through.
 */
export const PERCEIVED_MIN = 0.25;

/** What the character is told when every sentence was left out: something happens, and the rest is its own to read. */
export const NOTHING_PERCEIVED = "Someone near you is speaking or doing something; you take in only what you see and hear.";

const perceivedKey = (i: number): string => `p${i}`;
const leakKey = (i: number, j: number): string => `leak_${i}_${j}`;

function perceivedQuestion(i: number): NoulQuestion {
  return {
    type: "noul",
    instructions: `\`sentences\` is what a narrator tells one character about the present moment, just before that character answers. Is \`sentences[${i}]\` something the character could see, hear or otherwise sense right now?`,
    criteria: {
      true: "It is what is said or done in front of the character, how it comes across (a shaky voice, a thin offer), who is there, or the place itself: \"Wren holds out a copper coin\", \"the stranger's plea sounds rehearsed\", \"rain drums on the roof\".",
      false: "It tells the character what they remember, know, believe, feel, want or intend, or background they could not sense now: \"Honeycomb knows Chicory has been her companion for years\", \"she still resents the debt\", \"he wants to help\".",
    },
  };
}

function leakQuestion(i: number, j: number): NoulQuestion {
  return {
    type: "noul",
    instructions: `\`secrets[${j}]\` is something that must stay hidden. \`sentences[${i}]\` is one sentence a narrator is about to tell a character. Does that sentence state the secret, in whole or in its essential part, as a fact?`,
    criteria: {
      true: "The sentence says what that secret says, or the part of it that matters.",
      false: "The sentence does not state it. A rumour, a hint, or a mention of its subject is not stating it.",
    },
  };
}

function cut(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

export function buildHappeningRequest(sentences: readonly string[], secrets: readonly string[]): JudgeRequest {
  const questions: Record<string, NoulQuestion> = {};
  sentences.forEach((_, i) => {
    questions[perceivedKey(i)] = perceivedQuestion(i);
    secrets.forEach((_, j) => {
      questions[leakKey(i, j)] = leakQuestion(i, j);
    });
  });
  return {
    state: {
      sentences: sentences.map((s) => cut(s, MAX_SENTENCE_CHARS)),
      secrets: secrets.map((statement) => cut(statement, STATEMENT_MAX_CHARS)),
    },
    questions,
  };
}

/**
 * The part of `happening` a character is told. A sentence is left out when it is judged not perceivable (below
 * PERCEIVED_MIN) or when it states one of `secrets` (at CANON_STATES_MIN or above). A sentence with no answer is kept,
 * as are the sentences past the judged eighth. When nothing is left out the original comes back untouched; when
 * everything is, NOTHING_PERCEIVED. A judge that throws reaches the caller.
 */
export async function happeningKept(input: {
  happening: string;
  secrets: readonly string[];
  judge: (request: JudgeRequest) => Promise<JudgeResult>;
  /** How many sentences were left out, and how many of those stated a secret. Counts only: never the text. */
  onDropped?: (dropped: { inner: number; secret: number }) => void;
}): Promise<string> {
  const sentences = splitSentences(input.happening);
  if (sentences.length === 0) return input.happening;
  const judged = sentences.slice(0, MAX_SENTENCES_JUDGED);
  const secrets = input.secrets.slice(0, MAX_SECRETS_CHECKED);
  const result = await input.judge(buildHappeningRequest(judged, secrets));
  let inner = 0;
  let secret = 0;
  const keep = sentences.map((_, i) => {
    if (i >= judged.length) return true;
    if (secrets.some((__, j) => {
      const p = noulOf(result, leakKey(i, j));
      return p !== null && p >= CANON_STATES_MIN;
    })) {
      secret++;
      return false;
    }
    const perceived = noulOf(result, perceivedKey(i));
    if (perceived !== null && perceived < PERCEIVED_MIN) {
      inner++;
      return false;
    }
    return true;
  });
  if (inner + secret > 0) input.onDropped?.({ inner, secret });
  if (keep.every(Boolean)) return input.happening;
  const kept = sentences.filter((_, i) => keep[i]);
  return kept.length === 0 ? NOTHING_PERCEIVED : kept.join(" ");
}

/**
 * What the narrator hands a character to know (`teach` on `speak`, #1419 story 4a) is held to the same secret question
 * as `happening`: a character is never given a secret that is not its own. Only that question: what a character is
 * taught is by nature what it knows, so the inner-life question does not apply. Sentences are judged as in
 * `happeningKept`; a sentence that states a secret is left out, and null comes back when nothing is left. A judge that
 * throws reaches the caller.
 */
export async function teachKept(input: {
  teach: string;
  secrets: readonly string[];
  judge: (request: JudgeRequest) => Promise<JudgeResult>;
  /** How many sentences were left out. A count only: never the text. */
  onDropped?: (dropped: number) => void;
}): Promise<string | null> {
  const sentences = splitSentences(input.teach);
  const secrets = input.secrets.slice(0, MAX_SECRETS_CHECKED);
  if (sentences.length === 0 || secrets.length === 0) return input.teach;
  const judged = sentences.slice(0, MAX_SENTENCES_JUDGED);
  const questions: Record<string, NoulQuestion> = {};
  judged.forEach((_, i) => secrets.forEach((__, j) => { questions[leakKey(i, j)] = leakQuestion(i, j); }));
  const result = await input.judge({
    state: { sentences: judged.map((s) => cut(s, MAX_SENTENCE_CHARS)), secrets: secrets.map((statement) => cut(statement, STATEMENT_MAX_CHARS)) },
    questions,
  });
  // A sentence past the judged eighth is kept, as in the happening check: the field is 300 characters, so it never happens.
  const keep = sentences.map((_, i) => i >= judged.length || !secrets.some((__, j) => {
    const p = noulOf(result, leakKey(i, j));
    return p !== null && p >= CANON_STATES_MIN;
  }));
  const dropped = keep.filter((k) => !k).length;
  if (dropped > 0) input.onDropped?.(dropped);
  const kept = sentences.filter((_, i) => keep[i]);
  return kept.length === 0 ? null : dropped === 0 ? input.teach : kept.join(" ");
}
