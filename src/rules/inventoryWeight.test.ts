import { describe, it, expect } from "vitest";
import { inventoryItemWeight, inventoryItemWeightPerUnit } from "./inventoryWeight";

const VAULT = "dddebe6d-10ca-4404-9df2-a6e447a6c9aa";
const LIBRARY = "srd_grimoire_bundled_forgery_kit";

describe("inventoryItemWeightPerUnit", () => {
  it("resolves weight through the vault reference", () => {
    const map = new Map([[VAULT, 3]]);
    expect(inventoryItemWeightPerUnit({ item_id: VAULT, library_item_id: null, base_library_item_id: null }, map)).toBe(3);
  });

  it("resolves weight through the library reference — the bug this guards against", () => {
    // A library-sourced row has item_id === null; looking that up against a
    // map keyed by library id (as the old `inv.item_id` lookup did) silently
    // returned 0 and dropped it from carry weight.
    const map = new Map([[LIBRARY, 5]]);
    expect(inventoryItemWeightPerUnit({ item_id: null, library_item_id: LIBRARY, base_library_item_id: null }, map)).toBe(5);
  });

  it("returns 0 for free-text loot with no catalogue entry", () => {
    const map = new Map([[VAULT, 3]]);
    expect(inventoryItemWeightPerUnit({ item_id: null, library_item_id: null, base_library_item_id: null }, map)).toBe(0);
  });

  it("returns 0 when the referenced id isn't in the map yet", () => {
    expect(inventoryItemWeightPerUnit({ item_id: VAULT, library_item_id: null, base_library_item_id: null }, new Map())).toBe(0);
  });
});

describe("inventoryItemWeight", () => {
  it("multiplies per-unit weight by quantity for a vault item", () => {
    const map = new Map([[VAULT, 2]]);
    expect(inventoryItemWeight({ item_id: VAULT, library_item_id: null, base_library_item_id: null, quantity: 4 }, map)).toBe(8);
  });
});

describe("an entry on a base (#1359)", () => {
  // Bug caught: the weight looked up under the entry alone, so a Flame Tongue greatsword weighed what the longsword does
  // (or nothing, when only the composed reference is in the map).
  it("weighs the row by the base it is held on", () => {
    const map = new Map([["srd_flame_tongue@srd_longsword", 3], ["srd_flame_tongue@srd_greatsword", 6]]);
    const row = { item_id: null, library_item_id: "srd_flame_tongue", base_library_item_id: "srd_greatsword", quantity: 2 };
    expect(inventoryItemWeightPerUnit(row, map)).toBe(6);
    expect(inventoryItemWeight(row, map)).toBe(12);
  });
});
