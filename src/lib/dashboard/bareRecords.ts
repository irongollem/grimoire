import { collectMentions, tiptapToPlainText } from "@/lib/tiptap/tiptapText";

/** An NPC with no stat block, portrait or linked monster (the query says so); its prose decides the rest. */
export interface BareNpcCandidate {
  id: string;
  name: string;
  created_at: string;
  appearance: string | null;
  personality: string | null;
  backstory: string | null;
}

export interface BareLocationCandidate {
  id: string;
  name: string;
  created_at: string;
  description: string | null;
  player_summary: string | null;
  image_url: string | null;
  map_url: string | null;
  /** `map_recipe`'s maker: a window on an ancestor's map is a map with no `map_url`. */
  map_maker?: string | null;
  /** What the Cartographer's Publish writes; such a place has a map without a `map_url`. */
  map_layer_url: string | null;
}

export interface BareRecord {
  kind: "npc" | "location";
  id: string;
  name: string;
  created_at: string;
}

export const BARE_RECORDS_CAP = 8;

/** An @mention stores no name, so it flattens to nothing and has to be counted by itself. */
function written(value: string | null): boolean {
  return tiptapToPlainText(value).trim() !== "" || collectMentions(value).length > 0;
}

/**
 * The NPCs and places nobody has written anything about yet, newest first.
 * Derived on every read and stored nowhere. `notes` (where quick create puts its
 * one line) and `occupation` deliberately do not count.
 */
export function deriveBareRecords(
  npcs: readonly BareNpcCandidate[],
  locations: readonly BareLocationCandidate[],
): { rows: BareRecord[]; total: number } {
  const bare: BareRecord[] = [
    ...npcs
      .filter((npc) => ![npc.appearance, npc.personality, npc.backstory].some(written))
      .map(({ id, name, created_at }) => ({ kind: "npc" as const, id, name, created_at })),
    ...locations
      .filter(
        (place) =>
          !place.image_url &&
          !place.map_url &&
          place.map_maker !== "window" &&
          !place.map_layer_url &&
          ![place.description, place.player_summary].some(written),
      )
      .map(({ id, name, created_at }) => ({ kind: "location" as const, id, name, created_at })),
  ];
  bare.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { rows: bare.slice(0, BARE_RECORDS_CAP), total: bare.length };
}
