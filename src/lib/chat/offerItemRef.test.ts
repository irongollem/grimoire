import { describe, expect, it } from "vitest";
import { offerItemRef } from "./offerItemRef";

describe("offerItemRef", () => {
  // Bug caught: an offer for a Flame Tongue longsword read back as the bare entry, so the buyer got an entry with no
  // base (the database refuses it) or a greatsword's worth of the wrong item.
  it("joins the entry and its base into one reference", () => {
    expect(offerItemRef({ item_id: null, library_item_id: "srd_flame_tongue", base_library_item_id: "srd_longsword" })).toBe("srd_flame_tongue@srd_longsword");
  });

  // Bug caught: an offer sent before the library keys existed (a library id stored in `item_id`) losing its item.
  it("reads a message that only has item_id as that id", () => {
    expect(offerItemRef({ item_id: "srd_rope" })).toBe("srd_rope");
    expect(offerItemRef({ item_id: null })).toBeNull();
  });

  // Bug caught: the library key being ignored when item_id is null, so a library item sold through chat lost its link.
  it("takes the library item when the offer names one", () => {
    expect(offerItemRef({ item_id: null, library_item_id: "srd_rope", base_library_item_id: null })).toBe("srd_rope");
  });
});
