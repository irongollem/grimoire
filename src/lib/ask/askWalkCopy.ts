/**
 * The words and places "Design it with me" shows inside the Familiar (#1282): what a stop is called, where it sits in
 * the walk, where its chapter is, and what the composer says while the walk is waiting on the DM.
 */
import { sameStop, stepOf, type WalkState, type WalkStop, type WalkStopRef } from "@/lib/canon/canonWalk";

/** What the walk shows the pane: whether it is running, every stop with its state, and what it waits on. */
export interface AskWalkView {
  active: boolean;
  progress: readonly (WalkStop & { current: boolean })[];
  pitchWritten: boolean;
  /** The field guide holds a species, so a habitat can be drafted from them. */
  speciesKept: boolean;
  /** The stop whose question is waiting for words. */
  awaiting: WalkStopRef | null;
  /** A block holds a draft: typed words change it. */
  drafted: boolean;
  /** What the walk's drafts have cost so far, shown in the progress line. */
  spent: number;
}

/** What a stop is called: its section, or the character's notes. */
export function stopTitle(stop: WalkStopRef): string {
  const step = stepOf(stop.step);
  return stop.memberName === null ? step.title : `Notes on ${stop.memberName}`;
}

/** "Voice · 4 of 15": the stop's name and where it sits in the walk. */
export function stopEyebrow(stop: WalkStopRef, progress: readonly WalkStopRef[]): string {
  const at = progress.findIndex((s) => sameStop(s, stop));
  return at === -1 ? stopTitle(stop) : `${stopTitle(stop)} · ${at + 1} of ${progress.length}`;
}

/** Where the stop's words live in the canon. */
export function stopChapterPath(stop: WalkStopRef): string {
  return stop.memberId === null ? `/canon/${stepOf(stop.step).chapter}` : `/canon/backstories?backstory=${stop.memberId}`;
}

const STATE_WORD: Record<WalkState, string> = { filled: "Filled", skipped: "Skipped", todo: "To do" };
export const stateWord = (state: WalkState): string => STATE_WORD[state];

/** What the composer says: the awaited step's example, or how to change a draft; null leaves its usual line. */
export function composerPlaceholder(walk: Pick<AskWalkView, "awaiting" | "drafted">): string | null {
  if (walk.awaiting !== null) return `e.g. ${stepOf(walk.awaiting.step).placeholder}`;
  if (walk.drafted) return "Type what to change, or keep what you like";
  return null;
}

/** What the Familiar says when "Design it with me" begins: the two ways in, as chips under it. */
export const WALK_WAY_QUESTION =
  "We can go through your canon section by section, or you can just tell me about your campaign however you like and I will ask as we go.";

/** The Familiar's opening of an interview: an invitation to tell it in any order, and the way out into the canon. */
export const INTERVIEW_OPENING =
  "Tell me about your campaign in your own words: where it happens, who is in it, what is going wrong, anything at all. I will ask as we go, and whenever you like you can turn what you have told me into your canon.";

/** What "Turn this into my canon" says to the Familiar: the interview's instructions answer it with the story written up. */
export const INTERVIEW_TURN_MESSAGE = "Turn this into my canon.";

/** What the composer says while the interview is running. */
export const INTERVIEW_PLACEHOLDER = "Tell me about your campaign, in any order";
