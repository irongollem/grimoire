import { describe, expect, it } from "vitest";
import { parseItemArmor } from "@/rules/items/itemRules";
import { ARMOR_PRESETS, armorKindOf, armorOfType, CUSTOM_ARMOR, presetKeyOf } from "./itemArmorDraft";

describe("ARMOR_PRESETS", () => {
  // Bug caught: a preset that fills an armour the rules would refuse, saved as an item that wears as nothing.
  it.each(ARMOR_PRESETS.map((p) => [p.label, p.armor] as const))("%s is armour the rules accept as it stands", (_label, armor) => {
    expect(parseItemArmor(armor).errors).toEqual([]);
  });

  // PHB 2014 "Armor": chain mail is AC 16, no Dexterity, Strength 13, Stealth disadvantage; hide is 12 + Dex (max 2) with no penalty.
  it("fills the SRD numbers: chain mail's strength and stealth, hide's cap", () => {
    const chain = ARMOR_PRESETS.find((p) => p.key === "chain_mail")!.armor;
    expect(chain).toMatchObject({ category: "heavy", base: 16, dex: "none", strength: 13, stealth_disadvantage: true });
    const hide = ARMOR_PRESETS.find((p) => p.key === "hide")!.armor;
    expect(hide).toMatchObject({ category: "medium", base: 12, dex: 2 });
    expect(hide.stealth_disadvantage).toBeUndefined();
  });
});

describe("presetKeyOf", () => {
  // Bug caught: the select showing a preset's name for armour whose numbers have since been changed.
  it("names a preset only while the armour is exactly it, calls anything else custom, and nothing for no armour", () => {
    const leather = ARMOR_PRESETS.find((p) => p.key === "leather")!.armor;
    expect(presetKeyOf(leather)).toBe("leather");
    expect(presetKeyOf({ ...leather, base: 13 })).toBe(CUSTOM_ARMOR);
    expect(presetKeyOf(null)).toBe("");
    expect(presetKeyOf({ kind: "shield", bonus: 2 })).toBe("");
  });
});

describe("armorOfType", () => {
  const body = ARMOR_PRESETS[0].armor;
  const shield = { kind: "shield", bonus: 2 } as const;

  // Bug caught: changing an armour to a shield (or a ring) keeping the old armour, saving a ring with chain mail's numbers.
  it("keeps armour of the kind the type holds and drops any other", () => {
    expect(armorOfType("armor", body)).toBe(body);
    expect(armorOfType("shield", shield)).toBe(shield);
    expect(armorOfType("shield", body)).toBeNull();
    expect(armorOfType("armor", shield)).toBeNull();
    expect(armorOfType("ring", body)).toBeNull();
    expect(armorOfType("armor", null)).toBeNull();
  });

  it("holds body armour for an armor, a shield for a shield, and nothing for any other type", () => {
    expect(armorKindOf("armor")).toBe("body");
    expect(armorKindOf("shield")).toBe("shield");
    expect(armorKindOf("weapon")).toBeNull();
  });
});
