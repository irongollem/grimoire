import type { ItemDropMetadata } from "@/types/chat.types";

/**
 * Whether a drop's taker will know what it is, as `deliver_item_drop` decides it: the pack row's
 * own word when the drop carries one, otherwise only a mundane thing is known. Until then a card
 * keeps the rarity off, which would say it is magic before anyone has looked.
 */
export function dropIsIdentified(meta: Pick<ItemDropMetadata, "is_identified" | "item_rarity">): boolean {
  return meta.is_identified ?? meta.item_rarity === "mundane";
}
