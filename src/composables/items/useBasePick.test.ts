import { describe, expect, it, vi } from "vitest";
import { useBasePick } from "./useBasePick";
import type { ItemIndexEntry } from "@/types/item.types";

const rope = { id: "srd_rope" } as unknown as ItemIndexEntry;
const flame = { id: "srd_flame_tongue", bases: { items: [{ item: "srd_longsword" }] } } as unknown as ItemIndexEntry;

describe("useBasePick", () => {
  it("adds a plain entry at once", () => {
    // Fails on a base step forced on every entry.
    const add = vi.fn();
    useBasePick(add).pick(rope);
    expect(add).toHaveBeenCalledExactlyOnceWith("srd_rope");
  });
  it("holds an entry with bases until a base is chosen, then adds the whole reference", () => {
    // Fails on an add of the bare entry before the base step (the database refuses a row with no base).
    const add = vi.fn();
    const p = useBasePick(add);
    p.pick(flame);
    expect(add).not.toHaveBeenCalled();
    expect(p.pending.value).toEqual(flame);
    p.chosen.value = "srd_flame_tongue@srd_longsword";
    expect(add).toHaveBeenCalledExactlyOnceWith("srd_flame_tongue@srd_longsword");
    expect(p.pending.value).toBeNull();
  });
});
