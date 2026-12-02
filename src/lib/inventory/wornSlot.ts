/**
 * Where an item is worn on the paper doll (#1305). The seven slots an item reaches (head, neck, shoulders, hands,
 * waist, feet, clothes) are a field of the item, `worn_slot`; nothing is recognised by name at runtime.
 *
 * Words only come in once, when an item is created from text that does not say where it is worn (a library import,
 * the seed, a generated item): `deriveWornSlot` reads them and the result is stored. The editor shows that result
 * as a suggestion the DM can change.
 */
import type { InventorySlot } from "../../types/inventory.types.ts";

export type WornSlot = Extract<
  InventorySlot,
  "head" | "neck" | "shoulders" | "hands" | "waist" | "feet" | "clothes"
>;

/** The seven, in the order the doll draws them. */
export const WORN_SLOTS: readonly WornSlot[] = ["head", "neck", "shoulders", "hands", "waist", "feet", "clothes"];

export const WORN_SLOT_LABELS: Record<WornSlot, string> = {
  head: "Head",
  neck: "Neck",
  shoulders: "Shoulders",
  hands: "Hands",
  waist: "Waist",
  feet: "Feet",
  clothes: "Clothes",
};

/** What goes where, for the doll's "nothing fits here" note. */
export const WORN_SLOT_EXAMPLES: Record<WornSlot, string> = {
  head: "Helms, hats, hoods and circlets",
  neck: "Amulets, necklaces and pendants",
  shoulders: "Cloaks, capes and mantles",
  hands: "Gloves, gauntlets and bracers",
  waist: "Belts, girdles and sashes",
  feet: "Boots, shoes and slippers",
  clothes: "Robes, vestments and clothes",
};

/** The words that place an item on a slot. Only `deriveWornSlot` reads them. */
const SLOT_WORDS: Record<WornSlot, readonly string[]> = {
  head: ["helms?", "hats?", "circlets?", "headbands?", "crowns?", "diadems?", "goggles", "eyes of", "lenses", "helmets?", "hoods?"],
  neck: ["amulets?", "necklaces?", "periapts?", "medallions?", "pendants?", "talismans?", "scarabs?", "brooch(?:es)?"],
  shoulders: ["cloaks?", "capes?", "mantles?", "wings of flying", "pauldrons"],
  hands: ["gloves", "gauntlets", "bracers"],
  waist: ["belts?", "girdles?", "sash(?:es)?"],
  feet: ["boots", "slippers?", "shoes", "sandals", "footwear"],
  clothes: ["robes?", "vestments?", "clothes", "clothing"],
};

/** Only these kinds of item are worn by name; a "Belt Pouch" weapon or a "Boots of Speed" potion never is. */
const WORN_BY_NAME_TYPES: ReadonlySet<string> = new Set(["wondrous_item", "gear"]);

const COMPILED = WORN_SLOTS.map((slot) => {
  const alternation = SLOT_WORDS[slot].join("|");
  return {
    slot,
    whole: new RegExp(`^(?:${alternation})$`, "i"),
    within: new RegExp(`\\b(?:${alternation})\\b`, "i"),
  };
});

export function isWornSlot(slot: string): slot is WornSlot {
  return (WORN_SLOTS as readonly string[]).includes(slot);
}

export interface WornSlotSource {
  name: string;
  item_type: string;
  subtype?: string | null;
  tags: readonly string[];
}

/**
 * The slot an item described only in words is worn on, for an item being created from outside text: a tag or the
 * subtype that is a slot word ("boots", "helm"), else its name for wondrous items and gear ("Boots of the
 * Winterlands"). An item that fits several takes the first in the doll's order, so a "Winter Cloak" tagged as
 * clothing is worn on the shoulders. Null when no word places it.
 */
export function deriveWornSlot(item: WornSlotSource): WornSlot | null {
  const subtype = item.subtype ?? "";
  const byName = WORN_BY_NAME_TYPES.has(item.item_type);
  const hit = COMPILED.find(
    ({ whole, within }) =>
      item.tags.some((t) => whole.test(t.trim())) || within.test(subtype) || (byName && within.test(item.name)),
  );
  return hit?.slot ?? null;
}

/** What the doll asks of an item: its type, and the slot it says it is worn on. */
export interface WornSlotSubject {
  item_type: string;
  worn_slot?: InventorySlot | null;
}

/** Whether the item may be put in the slot. Body and ring go by type; a worn slot goes by the item's `worn_slot`; hands and the extra slots take anything. */
export function itemFitsSlot(item: WornSlotSubject, slot: InventorySlot): boolean {
  if (slot === "body") return item.item_type === "armor";
  if (slot === "ring") return item.item_type === "ring";
  if (isWornSlot(slot)) return item.worn_slot === slot;
  return true;
}
