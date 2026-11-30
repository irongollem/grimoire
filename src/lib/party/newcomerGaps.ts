/**
 * What a character does not know that the rest of the party does (#1292 6e), as the words and links the DM's
 * notice shows. The rows come from `get_newcomer_gaps`; the `kind` is the table the row lives in.
 */

export interface NewcomerGap {
  /** The table the row is in: `npcs`, `notes`, `canon_entries`... */
  kind: string;
  id: string;
  label: string;
  parent_kind: string | null;
  parent_id: string | null;
}

const KIND_LABELS: Record<string, string> = {
  canon_entries: "Canon",
  canon_lore_passages: "Lore",
  crafting_recipes: "Recipe",
  deities: "Deity",
  discovered_monsters: "Monster",
  faction_npcs: "Faction member",
  faction_party_members: "Faction member",
  factions: "Faction",
  locations: "Place",
  notes: "Note",
  npc_memories: "Memory",
  npcs: "NPC",
  pantheons: "Pantheon",
  puzzle_rooms: "Puzzle",
  quest_beats: "Quest beat",
  scriptorium_documents: "Handout",
  world_links: "Connection",
};

/** The page of a kind of row, by its id. A kind not listed has no page of its own. */
const KIND_ROUTES: Record<string, (id: string) => string> = {
  canon_entries: (id) => `/canon?entry=${id}`,
  crafting_recipes: (id) => `/crafting/${id}`,
  deities: (id) => `/deities/${id}`,
  factions: (id) => `/factions/${id}`,
  items: (id) => `/vault/${id}`,
  locations: (id) => `/locations/${id}`,
  notes: (id) => `/notes/${id}`,
  party_members: (id) => `/party/${id}`,
  npcs: (id) => `/npcs/${id}`,
  pantheons: (id) => `/pantheons/${id}`,
  puzzle_rooms: (id) => `/puzzles/${id}`,
  quests: (id) => `/quests/${id}`,
  scriptorium_documents: (id) => `/scriptorium/${id}`,
};

/**
 * Kinds `get_newcomer_gaps` returns that have no page to link to: a discovered monster is a row of what the party has
 * met, drawn inside its monster's page by the monster's id, which the gap does not carry.
 */
export const UNLINKED_GAP_KINDS: readonly string[] = ["discovered_monsters"];

/** Every kind the function can return (`private.newcomer_kinds()`); a test holds this equal to the migration. */
export const GAP_KINDS: readonly string[] = Object.keys(KIND_LABELS);

/** The tag before a gap's label. An unknown kind (a table the function learns later) shows its own name. */
export function gapKindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind.replaceAll("_", " ");
}

/** Where a gap's label links: its own page, else its parent's (a memory sits on an NPC), else nowhere. */
export function gapRoute(gap: NewcomerGap): string | null {
  const own = KIND_ROUTES[gap.kind];
  if (own) return own(gap.id);
  const parent = gap.parent_kind ? KIND_ROUTES[gap.parent_kind] : undefined;
  return parent && gap.parent_id ? parent(gap.parent_id) : null;
}

/** One gap's identity, for the device's list of the ones the DM chose to keep. */
export function gapKey(gap: Pick<NewcomerGap, "kind" | "id">): string {
  return `${gap.kind}:${gap.id}`;
}
