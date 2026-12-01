import { describe, expect, it } from "vitest";
import { addableOn } from "./addableBases";
import type { ItemIndexEntry } from "@/types/item.types";

const flame = {
  id: "srd_flame_tongue",
  bases: { items: [{ item: "srd_longsword" }, { item: "srd_greatsword" }] },
} as unknown as ItemIndexEntry;
const rope = { id: "srd_rope" } as unknown as ItemIndexEntry;

describe("addableOn", () => {
  it("offers an entry on a second base once one base is stocked", () => {
    // Fails on an "already stocked" set that compares entry ids (the second base could never be stocked).
    const left = addableOn(flame, new Set(["srd_flame_tongue@srd_longsword"]));
    expect(left?.bases?.items.map((b) => b.item)).toEqual(["srd_greatsword"]);
  });
  it("is gone when every base is stocked", () => {
    // Fails on an entry that stays offered with no base to choose.
    expect(addableOn(flame, new Set(["srd_flame_tongue@srd_longsword", "srd_flame_tongue@srd_greatsword"]))).toBeNull();
  });
  it("stocks a plain entry once", () => {
    // Fails on a plain item stocked twice.
    expect(addableOn(rope, new Set(["srd_rope"]))).toBeNull();
    expect(addableOn(rope, new Set())).toBe(rope);
  });
});
