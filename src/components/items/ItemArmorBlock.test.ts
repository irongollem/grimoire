// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import type { ItemArmor } from "@/types/itemRules.types";
import ItemArmorBlock from "./ItemArmorBlock.vue";

const CHAIN: ItemArmor = { kind: "body", category: "heavy", base: 16, dex: "none", strength: 13, stealth_disadvantage: true };
const mountBlock = (props: { itemType: "armor" | "shield" | "ring"; armor: ItemArmor | null; errors?: string[] }) => mount(ItemArmorBlock, { props });
const lastArmor = (w: ReturnType<typeof mountBlock>) => w.emitted("update:armor")?.at(-1)?.[0];

describe("ItemArmorBlock body armour", () => {
  // Bug caught: choosing a standard armour leaving the other fields at what they were, so chain mail saved with leather's Dexterity.
  it("fills category, base, dexterity, strength and stealth from the chosen preset", async () => {
    const w = mountBlock({ itemType: "armor", armor: null });
    await w.find("select").setValue("chain_mail");
    expect(lastArmor(w)).toEqual({ kind: "body", category: "heavy", base: 16, dex: "none", strength: 13, stealth_disadvantage: true });
  });

  // Bug caught: "Something else" opening no fields, so homebrew armour could not be typed, or resetting armour already being edited.
  it("offers homebrew armour as light armour to start from, and keeps armour that is already set", async () => {
    const w = mountBlock({ itemType: "armor", armor: null });
    await w.find("select").setValue("custom");
    expect(lastArmor(w)).toEqual({ kind: "body", category: "light", base: 10, dex: "full" });
    const set = mountBlock({ itemType: "armor", armor: CHAIN });
    await set.find("select").setValue("custom");
    expect(lastArmor(set)).toEqual(CHAIN);
  });

  // Bug caught: the fields appearing before there is armour to edit, so a half-filled one is saved.
  it("shows no fields until an armour is chosen, and offers the choice", () => {
    const w = mountBlock({ itemType: "armor", armor: null });
    expect(w.find("input").exists()).toBe(false);
    expect(w.text()).toContain("Choose its armor type");
  });

  // Bug caught: changing one number dropping the rest of the armour, or the preset still named after an edit.
  it("changing the base keeps every other field and becomes something else", async () => {
    const w = mountBlock({ itemType: "armor", armor: CHAIN });
    await w.find('input[min="0"][max="40"]').setValue("18");
    expect(lastArmor(w)).toEqual({ ...CHAIN, base: 18 });
    const select = w.find("select").element as HTMLSelectElement;
    expect(select.value).toBe("chain_mail");
    await w.setProps({ armor: { ...CHAIN, base: 18 } });
    expect((w.find("select").element as HTMLSelectElement).value).toBe("custom");
  });

  // PHB 2014 "Medium Armor": Dexterity up to 2. Bug caught: choosing "up to a limit" saving no number to limit by.
  it("a limited Dexterity bonus asks for its limit, and none or all drop it", async () => {
    const w = mountBlock({ itemType: "armor", armor: CHAIN });
    expect(w.text()).not.toContain("Dexterity limit");
    const dex = w.findAll("select")[2];
    await dex.setValue("capped");
    expect(lastArmor(w)).toMatchObject({ dex: 2 });
    await w.setProps({ armor: { ...CHAIN, dex: 2 } });
    expect(w.text()).toContain("Dexterity limit");
    await w.findAll("select")[2].setValue("full");
    expect(lastArmor(w)).toMatchObject({ dex: "full" });
  });

  // Bug caught: clearing the strength box saving 0 (an armour nobody can wear), or the stealth tick staying on `false` in the data.
  it("clears strength and stealth by removing the keys", async () => {
    const w = mountBlock({ itemType: "armor", armor: CHAIN });
    await w.find('input[min="1"][max="30"]').setValue("");
    expect(lastArmor(w)).not.toHaveProperty("strength");
    await w.find('input[type="checkbox"]').setValue(false);
    expect(lastArmor(w)).not.toHaveProperty("stealth_disadvantage");
  });

  // Bug caught: the errors the owner found being swallowed, so a refused save gives no reason.
  it("shows the errors it is given", () => {
    expect(mountBlock({ itemType: "armor", armor: CHAIN, errors: ["armor.base: expected a whole number from 0 to 40"] }).text()).toContain("armor.base");
  });
});

describe("ItemArmorBlock shield", () => {
  // Bug caught: a shield item offered body armour's fields, or showing a 2 it never saved.
  it("is one number, empty until given, and saves a shield", async () => {
    const w = mountBlock({ itemType: "shield", armor: null });
    expect(w.findAll("select")).toHaveLength(0);
    const input = w.find("input");
    expect((input.element as HTMLInputElement).value).toBe("");
    await input.setValue("3");
    expect(lastArmor(w)).toEqual({ kind: "shield", bonus: 3 });
    await input.setValue("");
    expect(lastArmor(w)).toBeNull();
  });

  // Bug caught: the kind not following the type, so a shield row that once was body armour shows chain mail's fields.
  it("ignores armour of the other kind", () => {
    const w = mountBlock({ itemType: "shield", armor: CHAIN });
    expect((w.find("input").element as HTMLInputElement).value).toBe("");
  });
});
