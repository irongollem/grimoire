import { describe, expect, it } from "vitest";
import { ENTITY_REGISTRY } from "./registry.ts";
import { validateFields } from "./tools.ts";

const item = ENTITY_REGISTRY.item;
const plate = { kind: "body", category: "heavy", base: 18, dex: "none" };
const plusOne = { passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }] };

describe("item armor and mechanics over MCP", () => {
  // Bug caught: the structured fields not being writable, so an agent could only send the retired text.
  it("accepts armor and mechanics", () => {
    const out = validateFields(item, { name: "Plate +1", item_type: "armor", armor: plate, mechanics: plusOne }, { partial: false });
    expect(out.armor).toEqual(plate);
    expect(out.mechanics).toEqual(plusOne);
  });

  // Bug caught: the retired text field still being accepted, so armour could again be written as prose.
  it("refuses armor_class", () => {
    expect(() => validateFields(item, { name: "Plate", armor_class: "18" }, { partial: false })).toThrow(/unknown field "armor_class"/i);
  });

  // Bug caught: an unknown key riding into the row because only the shape of the object was checked.
  it("refuses an unknown armor key with a sentence naming it", () => {
    expect(() => validateFields(item, { name: "x", armor: { ...plate, ac: 18 } }, { partial: false })).toThrow(/armor\.ac: unknown key/);
  });

  // Bug caught: a wrong value (a string for base) accepted, which would wear as NaN armour class.
  it("refuses a wrong armor value", () => {
    expect(() => validateFields(item, { name: "x", armor: { ...plate, base: "18" } }, { partial: false })).toThrow(/armor\.base/);
  });

  // Bug caught: half an item's magic stored when one effect is bad.
  it("refuses mechanics with an unknown effect kind or key", () => {
    expect(() => validateFields(item, { name: "x", mechanics: { passive: [{ kind: "teleport" }] } }, { partial: false })).toThrow(/unknown kind 'teleport'/);
    expect(() => validateFields(item, { name: "x", mechanics: { magic: 1 } }, { partial: false })).toThrow(/mechanics\.magic: unknown key/);
  });

  // Bug caught: a stringified payload slipping through as text.
  it("refuses a stringified armor", () => {
    expect(() => validateFields(item, { name: "x", armor: JSON.stringify(plate) }, { partial: false })).toThrow(/not a string/i);
  });

  // Bug caught: the tool description not telling the agent the shapes, so it guesses the old text.
  it("states the shapes in the field descriptions", () => {
    expect(item.create?.fields.armor?.description).toContain('"kind":"body"');
    expect(item.create?.fields.mechanics?.description).toContain("ac_bonus");
  });

  // Bug caught: weapon magic undocumented for an agent, or accepted malformed over MCP.
  it("documents and validates mechanics.weapon", () => {
    expect(item.create?.fields.mechanics?.description).toContain('"weapon"');
    expect(() => validateFields(item, { name: "x", mechanics: { weapon: { attack: 1, damage: 1, magical: true } } }, { partial: false })).not.toThrow();
    expect(() => validateFields(item, { name: "x", mechanics: { weapon: { bonus: 1 } } }, { partial: false })).toThrow(/mechanics\.weapon\.bonus: unknown key/);
  });
});

describe("item bases over MCP (#1359)", () => {
  const bases = { name: "{base} of Wounding", items: [{ item: "srd_longsword" }, { item: "srd_greatsword" }] };

  // Bug caught: `bases` not writable, so an agent could only create one row per base again.
  it("accepts a list of bases", () => {
    expect(validateFields(item, { name: "Wounding", item_type: "weapon", bases }, { partial: false }).bases).toEqual(bases);
  });

  // Bug caught: a base listed twice, or a name pattern that cannot place the base, stored because only the shape of the object was checked.
  it("refuses a duplicate base and a name without {base}, with the sentence that says why", () => {
    expect(() => validateFields(item, { name: "x", bases: { items: [{ item: "a" }, { item: "a" }] } }, { partial: false })).toThrow(/listed twice/);
    expect(() => validateFields(item, { name: "x", bases: { name: "Wounding", items: [{ item: "a" }] } }, { partial: false })).toThrow(/\{base\}/);
  });

  // Bug caught: an empty list stored, which the database refuses with no reason the agent can act on.
  it("refuses an empty list", () => {
    expect(() => validateFields(item, { name: "x", bases: { items: [] } }, { partial: false })).toThrow(/at least one base/);
  });
});
