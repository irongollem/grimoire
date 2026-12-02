import { describe, expect, it } from "vitest";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { ItemAiGenerated } from "@/ai/types";
import { generatedItemPayload } from "./generatedItemPayload";

function result(patch: Partial<ItemAiGenerated>): ItemAiGenerated {
  return {
    name: "Test", item_type: "armor", subtype: null, rarity: "rare", requires_attunement: false, attunement_requirements: null,
    weight: null, cost: null, damage_rolls: null, armor: null, effects: [], properties: [], weapon_range: null, versatile_damage: null,
    charges: null, recharge: null, description: "", mundane_description: null, game_benefits: "", curse_description: null, tags: [],
    image_prompt: "", image_url: null, ...patch,
  };
}
const plate = { kind: "body", category: "heavy", base: 18, dex: "none" } as const;
const plusOne: PassiveEffect = { kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] };

describe("generatedItemPayload", () => {
  // Bug caught: a generated Cloak of the Stag saved with no worn_slot, so it fitted no doll slot.
  it("sets worn_slot from the generated name once (#1305)", () => {
    expect(generatedItemPayload(result({ name: "Cloak of the Stag", item_type: "wondrous_item" }), null).worn_slot).toBe("shoulders");
    expect(generatedItemPayload(result({ name: "Orb of Stars", item_type: "wondrous_item" }), null).worn_slot).toBeNull();
  });

  // Bug caught: a generated Shortbow saved with the ammunition property and no ammo tag, so it fired "any" ammunition (#1305).
  it("tags a generated launcher with its ammunition, keeping the tags the model gave", () => {
    expect(generatedItemPayload(result({ name: "Shortbow of Gales", item_type: "weapon", properties: ["ammunition"], tags: ["magic"] }), null).tags).toEqual(["magic", "arrow"]);
  });

  it("flags a generated provision named Rations as a ration, and nothing else", () => {
    expect(generatedItemPayload(result({ name: "Rations (1 day)", item_type: "provision" }), null).is_ration).toBe(true);
    expect(generatedItemPayload(result({ name: "Rations (1 day)", item_type: "gear" }), null).is_ration).toBe(false);
  });

  // Bug caught: the armour or its effects not reaching the row, so a generated +1 plate wore as nothing.
  it("writes armor and the effects as mechanics.passive", () => {
    const row = generatedItemPayload(result({ armor: plate, effects: [plusOne] }), null);
    expect(row.armor).toEqual(plate);
    expect(row.mechanics).toEqual({ passive: [plusOne] });
  });

  // Bug caught: an item with no effects getting `{ passive: [] }` instead of `{}`.
  it("writes an empty mechanics object for an item that does nothing", () => {
    expect(generatedItemPayload(result({ armor: plate }), null).mechanics).toEqual({});
  });

  // Bug caught: body armour left on a ring after the DM overrode the item type, which would wear as armour.
  it("drops armour that does not match the item type", () => {
    expect(generatedItemPayload(result({ item_type: "ring", armor: plate }), null).armor).toBeNull();
    expect(generatedItemPayload(result({ item_type: "armor", armor: { kind: "shield", bonus: 2 } }), null).armor).toBeNull();
    expect(generatedItemPayload(result({ item_type: "shield", armor: { kind: "shield", bonus: 2 } }), null).armor).toEqual({ kind: "shield", bonus: 2 });
  });

  // Bug caught: an effect outside the generated subset surviving a client that trusts the wire.
  it("re-vets effects that arrive over the wire", () => {
    const hp = { kind: "hp_max", add: [{ kind: "flat", value: 10 }] };
    const row = generatedItemPayload(result({ effects: [plusOne, hp] as unknown as ItemAiGenerated["effects"] }), null);
    expect(row.mechanics).toEqual({ passive: [plusOne] });
  });

  // Bug caught: a generated +1 weapon's magic not reaching the row, or staying on an item that is not a weapon.
  it("writes weapon magic into mechanics.weapon for a weapon or ammunition only", () => {
    const weapon = { attack: 1, damage: 1, magical: true } as const;
    expect(generatedItemPayload(result({ item_type: "weapon", weapon, effects: [plusOne] }), null).mechanics).toEqual({ passive: [plusOne], weapon });
    expect(generatedItemPayload(result({ item_type: "ammunition", weapon }), null).mechanics).toEqual({ weapon });
    expect(generatedItemPayload(result({ item_type: "ring", weapon }), null).mechanics).toEqual({});
  });
});
