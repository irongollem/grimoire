import { describe, expect, it } from "vitest";
import { lootPlacementRows } from "./lootPlacementRows";

describe("lootPlacementRows", () => {
  // Bug caught: the matched row written instead of the reference on its base, or a beat's loot given a room (the database refuses both).
  it("writes the reference it was given, and one home", () => {
    const at = { campaign_id: "c1", kind: "item" as const, quantity: 1 };
    const rows = lootPlacementRows(
      [
        { ...at, home: { beat_id: "b1", quest_id: "q1" }, item_ref: "srd_vicious", label: "Vicious Battleaxe" },
        { ...at, home: { location_id: "l1" }, item_ref: "srd_rope", label: "Rope" },
      ],
      ["srd_vicious@srd_axe", "srd_rope"],
    );
    expect(rows).toEqual([
      { ...at, item_id: null, library_item_id: "srd_vicious", base_library_item_id: "srd_axe", label: "Vicious Battleaxe", beat_id: "b1", quest_id: "q1", location_id: null },
      { ...at, item_id: null, library_item_id: "srd_rope", base_library_item_id: null, label: "Rope", beat_id: null, quest_id: null, location_id: "l1" },
    ]);
  });
});
