import type { Tables } from "./database.generated.ts";

/**
 * `item_id` and `library_item_id` are at most one set (a DB check constraint enforces it); both null is legal:
 * free-text loot with no catalogue entry behind it. Resolve them through `src/lib/itemRef.ts`.
 *
 * What the columns mean beyond their type:
 * - `item_id`: At most one of these is set — a DB check constraint enforces it. Both null is legal: free-text loot
 *   with no catalogue entry behind it. Resolve them through `src/lib/itemRef.ts`, never by reading a
 *   column directly. the owner's own items row (uuid)
 * - `library_item_id`: shared library content (text id) — #819.
 */
export type NpcInventoryItem = Tables<"npc_inventory">;

export type NpcInventoryInsert = Omit<NpcInventoryItem, "id" | "user_id" | "updated_at">;
