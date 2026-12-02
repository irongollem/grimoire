import type { WornGear } from "@/rules/armorClass";
import type { AbilityKey } from "@/systems/dnd5e/engine/effects.types";
import type { Item } from "@/types/item.types";

/**
 * Worn gear that sets an ability to at least `value` while attuned (an Amulet of Health, a Belt of Giant Strength, Gloves of
 * Dexterity), as `wornGearByMember` would hand it: equipped, identified, attuned or not as stated.
 */
export function scoreGear(name: string, ability: AbilityKey, value: number, attuned: boolean): WornGear {
  const item = {
    id: name,
    user_id: "u1",
    name,
    item_type: "wondrous",
    subtype: null,
    rarity: "rare",
    requires_attunement: true,
    armor: null,
    mechanics: { passive: [{ kind: "ability_score", ability, op: "at_least", value, when: { attuned: true } }] },
    tags: [],
    description: "",
  } as unknown as Item;
  return { item, slot: null, attuned, equipped: true, identified: true };
}
