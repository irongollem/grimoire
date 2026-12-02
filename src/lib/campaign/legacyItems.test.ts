import { describe, expect, it } from "vitest";
import { upgradeItemArmor, upgradeItemCharges, upgradeItemRation, upgradeItemWornSlot } from "./legacyItems";

const armor = (armor_class: unknown, over: Record<string, unknown> = {}) => upgradeItemArmor({ id: "i", name: "Coat", item_type: "armor", armor_class, ...over });

describe("upgradeItemArmor", () => {
  // Bug: an older file's armor arriving with no armor value, so its wearer drops to 10 + Dex.
  it.each([
    ["18", { kind: "body", category: "heavy", base: 18, dex: "none" }],
    ["11 + Dex modifier", { kind: "body", category: "light", base: 11, dex: "full" }],
    ["14 + Dex modifier (max 2)", { kind: "body", category: "medium", base: 14, dex: 2 }],
  ])("reads %s", (text, expected) => {
    expect(armor(text)).toEqual({ id: "i", name: "Coat", item_type: "armor", armor: expected, mechanics: {} });
  });

  // Bug: the bonus counted twice, once in the total the text writes and once as an effect.
  it("takes a bonus off the total and makes it an effect, whether the text or the name says it", () => {
    const bonus = { passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }] };
    expect(armor("+1 (16)")).toMatchObject({ armor: { base: 16 }, mechanics: bonus });
    expect(armor("17", { name: "Chain Mail +1" })).toMatchObject({ armor: { base: 16 }, mechanics: bonus });
  });

  // Bug: "11 + Dex modifier +2" making a shield worth 11 (the report that started wave 5b).
  it.each([["+2", 2], ["2", 2], ["11 + Dex modifier +2", 2], ["a stout shield", 2]])("a shield written %s is worth %i", (text, bonus) => {
    expect(armor(text, { item_type: "shield" })).toMatchObject({ armor: { kind: "shield", bonus } });
  });

  // Bug: a file written since losing its own armor to the old key's reading, or a sword gaining armor.
  it("keeps an item's own data, gives nothing to what is not armor, and drops the old key either way", () => {
    expect(armor("18", { armor: { kind: "body", base: 12 } })).toEqual({ id: "i", name: "Coat", item_type: "armor", armor: { kind: "body", base: 12 } });
    expect(armor("18", { item_type: "weapon" })).toEqual({ id: "i", name: "Coat", item_type: "weapon" });
    expect(armor(null)).toEqual({ id: "i", name: "Coat", item_type: "armor" });
    const current = { id: "i", name: "Coat" };
    expect(upgradeItemArmor(current)).toBe(current);
  });
});

describe("upgradeItemWornSlot", () => {
  it("turns a slot tag into worn_slot and drops the tag, keeping the other tags (an old bundle's Boots lost their slot on import)", () => {
    expect(upgradeItemWornSlot({ name: "Boots", tags: ["magic", "feet"] })).toEqual({ name: "Boots", tags: ["magic"], worn_slot: "feet" });
  });

  it("takes the first slot in the doll's order when several tags name one", () => {
    expect(upgradeItemWornSlot({ tags: ["feet", "head"] })).toMatchObject({ worn_slot: "head", tags: [] });
  });

  it("keeps a worn_slot the file already has", () => {
    expect(upgradeItemWornSlot({ tags: ["feet"], worn_slot: "hands" })).toMatchObject({ worn_slot: "hands", tags: [] });
  });

  it("reads the words once for a file item with no slot tag and no worn_slot key, as the migration did for stored rows", () => {
    expect(upgradeItemWornSlot({ name: "Boots of Speed", item_type: "wondrous_item", tags: ["magic"] })).toMatchObject({ worn_slot: "feet" });
  });

  it("gives null to a file item whose words place it nowhere", () => {
    expect(upgradeItemWornSlot({ name: "Rope", item_type: "gear", tags: [] })).toMatchObject({ worn_slot: null });
  });

  it("keeps a worn_slot of null the file wrote, even when the name says boots (the DM cleared it)", () => {
    expect(upgradeItemWornSlot({ name: "Boots of Speed", item_type: "wondrous_item", tags: [], worn_slot: null })).toMatchObject({ worn_slot: null });
  });
});

describe("upgradeItemRation", () => {
  it("turns the ration tag into is_ration and drops the tag", () => {
    expect(upgradeItemRation({ name: "Hardtack", tags: ["food", "ration"] })).toEqual({ name: "Hardtack", tags: ["food"], is_ration: true });
  });

  it("reads a name starting Rations as a ration, as the old setting-out rule did", () => {
    expect(upgradeItemRation({ name: "Rations (1 day)", tags: [] })).toMatchObject({ is_ration: true });
  });

  it("does not read a name that merely begins with the letters", () => {
    expect(upgradeItemRation({ name: "Rationsmith Ledger", tags: [] })).toMatchObject({ is_ration: false });
  });

  it("keeps an is_ration the file already has", () => {
    expect(upgradeItemRation({ name: "Rations", tags: [], is_ration: false })).toMatchObject({ is_ration: false });
  });
});

describe("upgradeItemCharges", () => {
  // Bug: an old bundle's wand arriving with its recharge as text, which the jsonb column refuses, or as a string the editor cannot read.
  it.each([
    ["dawn", { when: "dawn", regain: "all" }],
    ["3 charges at dawn", { when: "dawn", regain: "3" }],
    ["up to 3 charges at dawn", { when: "dawn", regain: "3" }],
    ["1d4 at dusk", { when: "dusk", regain: "1d4" }],
    ["Regains 1d6+4 charges daily at dawn", { when: "dawn", regain: "1d6+4" }],
    // Bug caught: the dice were read only when they stood right before "at", so these regained all.
    ["regains 1d6 + 1 charges on a long rest", { when: "long_rest", regain: "1d6+1" }],
    ["1 charge per day at dawn", { when: "dawn", regain: "1" }],
    ["regains one charge at dawn", { when: "dawn", regain: "1" }],
    ["2d4 at dawn, if it was used", { when: "dawn", regain: "2d4" }],
    ["regains 1d3 charges daily", { when: "dawn", regain: "1d3" }],
    ["1d4 charges at sunset", { when: "dusk", regain: "1d4" }],
    ["2 charges at a short rest", { when: "short_rest", regain: "2" }],
    ["Regains 1d6 charges at dawn. If you spend the last charge, the wand may be destroyed", { when: "dawn", regain: "1d6", destroy_on_last: true }],
  ])("reads %j", (text, expected) => {
    expect(upgradeItemCharges({ name: "Wand", recharge: text })).toEqual({ name: "Wand", recharge: expected });
  });

  // Bug: "no" read as a time because it contains letters, giving a wand that recharges at nothing.
  it.each(["no", "", "  ", "never"])("reads %j as no recharge", (text) => {
    expect(upgradeItemCharges({ recharge: text })).toEqual({ recharge: null });
  });

  // Bug caught: words naming no time a recharge can hold ("1d3", "at midnight") vanished on import, the column holding them gone.
  it.each(["1d3 charges", "regains 1d4 charges each day at midnight"])("keeps %j in the DM's notes and recharges at nothing", (text) => {
    expect(upgradeItemCharges({ recharge: text })).toEqual({ recharge: null, dm_notes: JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `Recharge (from an older file): ${text}` }] }] }) });
  });

  it("adds the words to notes the item already has, rich or plain", () => {
    const rich = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Cursed." }] }] });
    const upgraded = upgradeItemCharges({ recharge: "at moonrise", dm_notes: rich });
    expect(JSON.parse(upgraded.dm_notes as string).content.map((p: { content: { text: string }[] }) => p.content[0]!.text)).toEqual(["Cursed.", "Recharge (from an older file): at moonrise"]);
    expect(upgradeItemCharges({ recharge: "at moonrise", dm_notes: "Cursed." }).dm_notes).toBe("Cursed.\n\nRecharge (from an older file): at moonrise");
  });

  it("keeps a recharge that is already data, and an item with none", () => {
    const data = { when: "dawn", regain: "all" };
    expect(upgradeItemCharges({ recharge: data })).toEqual({ recharge: data });
    expect(upgradeItemCharges({ recharge: null })).toEqual({ recharge: null });
    const bare = { name: "Rope" };
    expect(upgradeItemCharges(bare)).toEqual(bare);
  });

  // Bug: an old file's linked spells vanishing on import, the wand arriving with nothing to cast.
  it("turns spell_ids into mechanics.spells at one charge, beside the rules the item already has", () => {
    expect(upgradeItemCharges({ name: "Wand", spell_ids: ["s1", "s2"], mechanics: { passive: [] } })).toEqual({
      name: "Wand",
      mechanics: { passive: [], spells: [{ spell_id: "s1", cost: 1 }, { spell_id: "s2", cost: 1 }] },
    });
    expect(upgradeItemCharges({ spell_ids: ["s1"] })).toEqual({ mechanics: { spells: [{ spell_id: "s1", cost: 1 }] } });
  });

  it("drops an empty spell_ids, and does not overwrite spells the file already has", () => {
    expect(upgradeItemCharges({ spell_ids: [], mechanics: {} })).toEqual({ mechanics: {} });
    const mechanics = { spells: [{ spell_id: "s1", cost: 3 }] };
    expect(upgradeItemCharges({ spell_ids: ["s1"], mechanics })).toEqual({ mechanics });
  });
});
