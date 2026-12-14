/**
 * The rows quick create files. The typed line always lands in a column only the DM reads, and everything starts
 * hidden from players, because a thing jotted down mid-session has not been revealed to anybody.
 */
import { blankEncounter } from "@/lib/encounters/blankEncounter";
import type { EncounterInsert } from "@/types/encounter.types";
import type { NpcInsert } from "@/types/npc.types";
import type { QuestInsert } from "@/types/quest.types";
import type { NoteInsert } from "@/types/notes.types";
import type { LocationInsert } from "@/types/location.types";

/** One typed line as the TipTap document a rich text column holds; a blank line is no document at all. */
export function lineToRich(line: string): string | null {
  const text = line.trim();
  if (!text) return null;
  return JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
}

export function npcPayload(name: string, line: string, placeId: string | null): Omit<NpcInsert, "campaign_id"> {
  return {
    name,
    notes: lineToRich(line),
    location_id: placeId,
    audience: "nobody",
    status: "alive",
    relationship: "unknown",
  };
}

export function questPayload(title: string, line: string, placeId: string | null): Omit<QuestInsert, "campaign_id"> {
  return {
    title,
    // `summary` is shown to players, so the DM's line never goes there.
    summary: null,
    dm_content: lineToRich(line),
    location_id: placeId,
    status: "undiscovered",
    parent_quest_id: null,
    giver_npc_id: null,
    tags: [],
    started_at: null,
    resolved_at: null,
  };
}

export function notePayload(title: string, line: string): Omit<NoteInsert, "campaign_id"> {
  return { title, content: lineToRich(line), audience: "nobody", is_pinned: false, tags: [] };
}

export function encounterPayload(name: string, line: string, placeId: string | null): Omit<EncounterInsert, "campaign_id"> {
  return { ...blankEncounter(name, placeId), description: lineToRich(line) };
}

export function locationPayload(name: string, line: string, parentId: string | null): Omit<LocationInsert, "campaign_id"> {
  return { name, notes: lineToRich(line), parent_id: parentId, location_type: "other", audience: "nobody" };
}
