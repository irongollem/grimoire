/**
 * The line under a place's name on the phone (#1460, design 13, frames 17, 18, 23 and 28): "Building in Redbrook",
 * "Town in The March · 2 quests", "Room · explored, not cleared". The lead ("Building in <parent>") is drawn by the
 * head, because the parent is a link up; this file words everything after it.
 */
import type { LocationStateFact } from "@/types/locationState.types";

/** What the log currently answers per fact; a fact never asserted is absent, which is not the same as false. */
export type PlaceFacts = Partial<Record<LocationStateFact, boolean>>;

/** A room looked at and not yet cleared: the "not cleared" of frames 06 and 28. An unexplored room has none. */
export function isNotCleared(facts: PlaceFacts): boolean {
  return facts.explored === true && facts.cleared !== true;
}

/**
 * A room's progress in one phrase: "explored, not cleared". "Not cleared" is said only once the room is explored,
 * because an unexplored room has not been looked at yet. Nothing asserted at all says nothing.
 */
export function progressWords(facts: PlaceFacts): string {
  const parts: string[] = [];
  if (facts.explored === true) parts.push("explored");
  if (facts.cleared === true) parts.push("cleared");
  else if (isNotCleared(facts)) parts.push("not cleared");
  if (facts.looted === true) parts.push("looted");
  return parts.join(", ");
}

export interface SubtitleTailInput {
  /** The levels a site stacks, or null for a place that is not the top of a stack. */
  levels: number | null;
  /** Quests with a beat staged here or in one of its rooms. */
  questCount: number;
  /** Only a room carries its progress in the line; elsewhere the Read tab's Progress says it. */
  interior: boolean;
  facts: PlaceFacts;
}

/** The items after the lead, in the order the frames draw them; joined by the caller with a middle dot. */
export function subtitleTail({ levels, questCount, interior, facts }: SubtitleTailInput): string[] {
  const items: string[] = [];
  if (levels !== null) items.push(`${levels} levels`);
  if (questCount > 0) items.push(`${questCount} quest${questCount === 1 ? "" : "s"}`);
  if (interior) {
    const words = progressWords(facts);
    if (words) items.push(words);
  }
  return items;
}
