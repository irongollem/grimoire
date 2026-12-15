import { describe, it, expect } from "vitest";
import { contentItemIds, entryIdOf, holderItemIds, inventoryItemRef, itemRefColumns, itemRefOn, sameItemRef, splitItemRef } from "./itemRef";

const VAULT = "dddebe6d-10ca-4404-9df2-a6e447a6c9aa";
const LIBRARY = "srd_grimoire_bundled_forgery_kit";

describe("inventoryItemRef", () => {
  it("returns the vault id when the row references the owner's own item", () => {
    expect(inventoryItemRef({ item_id: VAULT, library_item_id: null, base_library_item_id: null })).toBe(VAULT);
  });

  it("returns the library id when the row references shared content", () => {
    expect(inventoryItemRef({ item_id: null, library_item_id: LIBRARY, base_library_item_id: null })).toBe(LIBRARY);
  });

  it("returns null for free-text loot with no catalogue entry", () => {
    // Both-null is legal and common — the caller must handle absence rather
    // than being handed a placeholder id that resolves to nothing.
    expect(inventoryItemRef({ item_id: null, library_item_id: null, base_library_item_id: null })).toBeNull();
  });
});

describe("itemRefColumns", () => {
  it("routes a uuid to item_id", () => {
    expect(itemRefColumns(VAULT)).toEqual({ item_id: VAULT, library_item_id: null, base_library_item_id: null });
  });

  it("routes a library text id to library_item_id", () => {
    // The whole point: this value in item_id is the 22P02 that started #815.
    expect(itemRefColumns(LIBRARY)).toEqual({ item_id: null, library_item_id: LIBRARY, base_library_item_id: null });
  });

  it("yields both null for no selection", () => {
    expect(itemRefColumns(null)).toEqual({ item_id: null, library_item_id: null, base_library_item_id: null });
    expect(itemRefColumns(undefined)).toEqual({ item_id: null, library_item_id: null, base_library_item_id: null });
    expect(itemRefColumns("")).toEqual({ item_id: null, library_item_id: null, base_library_item_id: null });
  });

});

describe("sameItemRef", () => {
  it("matches two rows referencing the same vault item", () => {
    expect(sameItemRef({ item_id: VAULT, library_item_id: null, base_library_item_id: null }, { item_id: VAULT, library_item_id: null, base_library_item_id: null })).toBe(true);
  });

  it("matches two rows referencing the same library item", () => {
    expect(sameItemRef({ item_id: null, library_item_id: LIBRARY, base_library_item_id: null }, { item_id: null, library_item_id: LIBRARY, base_library_item_id: null })).toBe(true);
  });

  it("does not match across the two id spaces", () => {
    expect(sameItemRef({ item_id: VAULT, library_item_id: null, base_library_item_id: null }, { item_id: null, library_item_id: LIBRARY, base_library_item_id: null })).toBe(false);
  });

  it("never matches two free-text rows", () => {
    // Two unlinked rows both named "a bloodied ledger" are not the same item;
    // treating null as equal would silently stack unrelated loot.
    expect(sameItemRef({ item_id: null, library_item_id: null, base_library_item_id: null }, { item_id: null, library_item_id: null, base_library_item_id: null })).toBe(false);
  });
});

describe("holderItemIds", () => {
  it("names the items tagged container and the packs, and nothing else", () => {
    const ids = holderItemIds([
      { id: "sack", tags: ["container"] },
      { id: "pack", tags: [], bundle_items: [{ library_item_id: "rope" }] },
      { id: "rope", tags: ["gear"], bundle_items: [] },
      { id: "sword", tags: [] },
    ]);
    expect([...ids].sort()).toEqual(["pack", "sack"]);
  });
});

describe("contentItemIds", () => {
  it("names the items that carry a written document and not the ones with none", () => {
    const ids = contentItemIds([
      { id: "letter", content: "Dear Bram," },
      { id: "sword", content: null },
    ]);
    expect([...ids]).toEqual(["letter"]);
  });
});

describe("an entry on a base (#1359)", () => {
  const FLAME = "srd_flame_tongue";

  // Bug caught: the base dropped when a row's reference is read, so a Flame Tongue greatsword stacked with a longsword one.
  it("reads a row's reference with its base, and two bases do not stack", () => {
    const longsword = { item_id: null, library_item_id: FLAME, base_library_item_id: "srd_longsword" };
    const greatsword = { ...longsword, base_library_item_id: "srd_greatsword" };
    expect(inventoryItemRef(longsword)).toBe("srd_flame_tongue@srd_longsword");
    expect(sameItemRef(longsword, longsword)).toBe(true);
    expect(sameItemRef(longsword, greatsword)).toBe(false);
    expect(sameItemRef(longsword, { ...longsword, base_library_item_id: null })).toBe(false);
  });

  // Bug caught: `entry@base` written whole into one column (the foreign key refuses it), or the base lost on a write.
  it("splits a reference into the columns it belongs in, base included", () => {
    expect(itemRefColumns("srd_flame_tongue@srd_longsword")).toEqual({ item_id: null, library_item_id: FLAME, base_library_item_id: "srd_longsword" });
    expect(itemRefColumns(`${VAULT}@srd_longsword`)).toEqual({ item_id: VAULT, library_item_id: null, base_library_item_id: "srd_longsword" });
  });

  // Bug caught: a /vault link built from the whole reference, which names no entry.
  it("gives the entry alone for a link, and round-trips", () => {
    expect(entryIdOf("srd_flame_tongue@srd_longsword")).toBe(FLAME);
    expect(splitItemRef(itemRefOn(FLAME, "srd_longsword"))).toEqual({ entryId: FLAME, baseId: "srd_longsword" });
    expect(itemRefOn(FLAME, null)).toBe(FLAME);
  });
});
