import type { Enums, Tables } from "./database.generated.ts";

export type InventorySlot = Enums<"inventory_slot">;

export type InventoryLocation =
  | "equipped"
  | "belt"
  | "backpack"
  | "container"
  | "stored";

/** A row's condition (#1102), worst to best. Crafting reads it through `src/lib/items/quality.ts`. */
export type ItemQuality = "ruined" | "poor" | "standard" | "fine" | "masterwork";

/**
 * `item_id` and `library_item_id` are at most one set (a DB check constraint enforces it); both null is legal:
 * free-text loot with no catalogue entry behind it. Resolve them through `src/lib/itemRef.ts`, never by reading a
 * column directly. `slot` is only set when location = 'equipped', `container_id` only when location = 'container';
 * `is_equipped` is legacy, derived from location='equipped'; `current_charges` null = full (use Item.charges as max);
 * `is_identified` false = players see only mundane_description; `quality` ("ruined" rows can never be spent) replaced
 * the ruined flag (#1102); `curse_revealed` is DM-toggled.
 *
 * What the columns mean beyond their type:
 * - `item_id`: the owner's own items row (uuid)
 * - `library_item_id`: shared library content (text id) — #815.
 * - `carried_by`: party_member id; null = party stash.
 * - `current_charges`: remaining charges; null = full (use Item.charges as max)
 * - `curse_revealed`: DM-toggled: players only see curse_description when true.
 */
export type PartyInventoryItem = Omit<Tables<"party_inventory">, "location" | "quality"> & {
  location: InventoryLocation;
  quality: ItemQuality;
};

export type PartyInventoryInsert = Omit<
  PartyInventoryItem,
  "id" | "user_id" | "updated_at" | "current_charges" | "sort_order" | "is_identified" | "curse_revealed" | "quality"
> & { quality?: ItemQuality; current_charges?: number | null; sort_order?: number; is_identified?: boolean; curse_revealed?: boolean };
export type PartyInventoryUpdate = Partial<
  Pick<
    PartyInventoryItem,
    | "quantity"
    | "carried_by"
    | "location"
    | "slot"
    | "is_container"
    | "container_id"
    | "is_attuned"
    | "is_equipped"
    | "is_identified"
    | "notes"
    | "name"
    | "current_charges"
    | "sort_order"
    | "curse_revealed"
    | "quality"
  >
>;
