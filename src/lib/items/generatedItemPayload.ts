import type { ItemAiGenerated } from "@/ai/types";
import { isWeaponType, type ItemInsert } from "@/types/item.types";
import { vetGeneratedItemRules } from "@/ai/itemRulesPrompt";
import type { ItemArmor } from "@/types/itemRules.types";
import { parseItemRecharge } from "@/rules/items/itemRules";import { deriveWornSlot } from "@/lib/inventory/wornSlot";
import { isRationName, withLauncherAmmoTag } from "@/lib/library/open5eImport";
import { toTiptapJson } from "@/lib/tiptap/markdownToTiptap";

/** An armour kind goes only on an item of that type: a shield's bonus on a "armor" row, or body armour on a ring, would wear as something it is not. */
function armorForType(armor: ItemArmor | null, itemType: ItemInsert["item_type"]): ItemArmor | null {
  if (armor === null) return null;
  if (armor.kind === "shield") return itemType === "shield" ? armor : null;
  return itemType === "armor" ? armor : null;
}

export function generatedItemPayload(result: ItemAiGenerated, campaignId: string | null): ItemInsert {
  // The server vets already; the same rule runs here because the answer arrives over the wire and `item_type` can be overridden after it.
  const rules = vetGeneratedItemRules({ armor: result.armor, effects: result.effects, weapon: result.weapon });
  return {
    name: result.name,
    item_type: result.item_type,
    subtype: result.subtype ?? null,
    // The model names the item; where it is worn is read from the words once, here (#1305).
    worn_slot: deriveWornSlot({ name: result.name, item_type: result.item_type, subtype: result.subtype ?? null, tags: result.tags ?? [] }),
    rarity: result.rarity,
    requires_attunement: result.requires_attunement ?? false,
    attunement_requirements: result.attunement_requirements ?? null,
    weight: result.weight !== null && result.weight !== undefined ? parseFloat(String(result.weight)) || null : null,
    cost: result.cost ?? null,
    damage_rolls: result.damage_rolls ?? null,
    armor: armorForType(rules.armor, result.item_type),
    mechanics: {
      ...(rules.effects.length > 0 ? { passive: rules.effects } : {}),
      // Weapon magic goes only on a weapon or ammunition, as armour goes only on armour.
      ...(rules.weapon !== null && isWeaponType(result.item_type) ? { weapon: rules.weapon } : {}),
    },
    properties: result.properties ?? [],
    weapon_range: result.weapon_range ?? null,
    versatile_damage: result.versatile_damage ?? null,
    charges: result.charges ?? null,
    recharge: parseItemRecharge(result.recharge),
    description: result.description ? toTiptapJson(result.description) : "",
    mundane_description: result.mundane_description ? toTiptapJson(result.mundane_description) : null,
    source: "Grimoire:AI",
    tags: withLauncherAmmoTag(result.tags ?? [], result.properties ?? [], result.name),
    is_ration: isRationName(result.name) && result.item_type === "provision",
    image_url: result.image_url ?? null,
    image_focal_point: null,
    curse_description: result.curse_description ?? null,
    is_arcane_focus: false,
    ai_provenance: result.ai_provenance ?? null,
    campaign_id: campaignId,
  };
}
