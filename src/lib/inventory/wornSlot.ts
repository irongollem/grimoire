/**
 * Where an item is worn on the paper doll: the one rule for the seven slots an
 * item reaches by its words (head, neck, shoulders, hands, waist, feet, clothes).
 *
 * An item is worn where it says so, in this order of authority:
 *  1. an explicit slot-id tag ("feet") is the DM's word and wins outright;
 *  2. a tag or the subtype that is one of the slot's words ("boots", "helm");
 *  3. its name, for wondrous items and gear only ("Boots of the Winterlands"),
 *     so a "Belt Pouch" weapon or a potion labelled "Boots of Speed" is never worn.
 *
 * `NAME_TERMS` is also the list the seed script and its SQL twin tag library rows
 * with (`src/lib/library/slotTags.ts`), so it must not change on its own.
 */
import type { InventorySlot } from "@/types/inventory.types";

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

/** What the seed and its SQL twin tag by. Insertion order is `SLOT_TAG_ORDER`. */
export const NAME_TERMS = {
  neck: ["amulets?", "necklaces?", "periapts?", "medallions?", "pendants?", "talismans?", "scarabs?", "brooch(?:es)?"],
  shoulders: ["cloaks?", "capes?", "mantles?", "wings of flying"],
  feet: ["boots", "slippers?"],
  hands: ["gloves", "gauntlets", "bracers"],
  waist: ["belts?", "girdles?"],
  head: ["helms?", "hats?", "circlets?", "headbands?", "crowns?", "diadems?", "goggles", "eyes of", "lenses"],
  clothes: ["robes?", "vestments?", "clothes"],
} as const satisfies Record<WornSlot, readonly string[]>;

/** Further words that place an item on the doll but are not part of the seed's list. */
const EXTRA_WORDS: Record<WornSlot, readonly string[]> = {
  head: ["helmets?", "hoods?"],
  neck: [],
  shoulders: ["pauldrons"],
  hands: [],
  waist: ["sash(?:es)?"],
  feet: ["shoes", "sandals", "footwear"],
  clothes: ["clothing"],
};

/** Only these kinds of item are worn by name. */
const WORN_BY_NAME_TYPES: ReadonlySet<string> = new Set(["wondrous_item", "gear"]);

const COMPILED = WORN_SLOTS.map((slot) => {
  const alternation = [...NAME_TERMS[slot], ...EXTRA_WORDS[slot]].join("|");
  return {
    slot,
    whole: new RegExp(`^(?:${alternation})$`, "i"),
    within: new RegExp(`\\b(?:${alternation})\\b`, "i"),
  };
});

export interface WornSlotSubject {
  name: string;
  item_type: string;
  subtype?: string | null;
  tags: readonly string[];
}

function isWornSlot(tag: string): tag is WornSlot {
  return (WORN_SLOTS as readonly string[]).includes(tag);
}

/** The slot a DM set on the item by tag, if any. */
export function explicitWornSlot(tags: readonly string[]): WornSlot | null {
  return tags.find(isWornSlot) ?? null;
}

/** The tags with the worn-on slot replaced (or removed, for null), other tags and their order kept. */
export function withWornSlot(tags: readonly string[], slot: WornSlot | null): string[] {
  const rest = tags.filter((t) => !isWornSlot(t));
  return slot ? [...rest, slot] : rest;
}

/** Every doll slot the item is worn on. */
export function wornSlotsOf(item: WornSlotSubject): WornSlot[] {
  const explicit = item.tags.filter(isWornSlot);
  if (explicit.length > 0) return WORN_SLOTS.filter((s) => explicit.includes(s));
  const subtype = item.subtype ?? "";
  const byName = WORN_BY_NAME_TYPES.has(item.item_type);
  return COMPILED.filter(
    ({ whole, within }) =>
      item.tags.some((t) => whole.test(t.trim())) || within.test(subtype) || (byName && within.test(item.name)),
  ).map(({ slot }) => slot);
}

/** Whether the item may be put in the slot. Body and ring go by type; hands and the extra slots take anything. */
export function itemFitsSlot(item: WornSlotSubject, slot: InventorySlot): boolean {
  if (slot === "body") return item.item_type === "armor";
  if (slot === "ring") return item.item_type === "ring";
  if (isWornSlot(slot)) return wornSlotsOf(item).includes(slot);
  return true;
}
