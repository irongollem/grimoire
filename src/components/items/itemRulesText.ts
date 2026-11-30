import { describePassive } from "@/components/features/mechanics/passiveKinds";
import { isUuid } from "@/lib/library/contentIdentity";
import type { Item } from "@/types/item.types";

/**
 * What an item sheet says of an item's rules (#911 wave 5b), written from its `armor` and `mechanics` and nothing else: the
 * effects as lines, and the note a body armour that has no armour yet gets. Nothing reads the item's text or name.
 */

/** Each effect the item holds, in words. An item whose `mechanics` the viewer was not given (a player's projection of an unidentified item) has none. */
export function itemEffectLines(item: Pick<Item, "mechanics">): string[] {
  const passive = item.mechanics?.passive;
  return passive === undefined ? [] : passive.map(describePassive);
}

/**
 * The line a body armour without `armor` shows in place of its armor class: a library row cannot be edited, so it is told to
 * pick a typed version or customise it; an own row, to choose its armour type. Nothing for a viewer who cannot change it
 * (`canEdit` false) and nothing for anything that is not body armour.
 */
export function missingArmorNote(item: Pick<Item, "id" | "item_type" | "armor">, canEdit: boolean): string | null {
  if (item.item_type !== "armor" || item.armor !== null || !canEdit) return null;
  return isUuid(item.id) ? "Choose its armor type." : "Pick a typed version, or customise it.";
}
