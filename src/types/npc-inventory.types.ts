import type { Tables } from "./database.generated.ts";

/**
 * `item_id` and `library_item_id` are at most one set (a DB check constraint enforces it); both null is legal:
 * free-text loot with no catalogue entry behind it. Resolve them through `src/lib/itemRef.ts`.
 */
export type NpcInventoryItem = Tables<"npc_inventory">;

export type NpcInventoryInsert = Omit<NpcInventoryItem, "id" | "user_id" | "updated_at">;
