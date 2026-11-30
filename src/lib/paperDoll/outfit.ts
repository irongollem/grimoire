import type { DollOutfit } from "@edge-shared/paperDoll/types.ts";
import type { WornGear } from "@/rules/armorClass";

/**
 * The tag a clothes-slot item carries when it is a robe or vestments. A robe is told from other clothes by this tag, which is
 * data on the row; its name is never read (#1305). No row carries it until the migration that tags the existing ones runs.
 */
export const ROBES_TAG = "robes";

const inSlot = (gear: WornGear[], slot: WornGear["slot"]) => gear.filter((g) => g.slot === slot);

/**
 * Choose the first body armour's outfit by its category, otherwise robes or clothes from the clothes slot. With neither
 * armour nor clothes, show underclothes.
 */
export function dollOutfitFor(gear: WornGear[]): DollOutfit {
  for (const g of inSlot(gear, "body")) {
    const armor = g.item.armor;
    if (armor === null || armor.kind !== "body") continue;
    if (armor.category === "light") return "armour_light";
    if (armor.category === "medium") return "armour_medium";
    return "armour_heavy";
  }
  const clothes = inSlot(gear, "clothes");
  if (clothes.length === 0) return "underclothes";
  return clothes.some((g) => g.item.tags.includes(ROBES_TAG)) ? "robes" : "clothes";
}
