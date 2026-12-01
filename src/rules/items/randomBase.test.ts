import { describe, expect, it } from "vitest";
import { randomBaseRef } from "./randomBase";

const entry = { id: "srd_flame_tongue", bases: { items: [{ item: "a" }, { item: "b" }, { item: "c" }] } };

describe("randomBaseRef", () => {
  it("picks the base the generator points at", () => {
    // Fails on a pick that ignores the generator (always the first base).
    expect(randomBaseRef(entry, () => 0.7)).toBe("srd_flame_tongue@c");
    expect(randomBaseRef(entry, () => 0)).toBe("srd_flame_tongue@a");
  });
  it("never runs off the end of the list", () => {
    // Fails on an index of length (a generator returning 1 exactly).
    expect(randomBaseRef(entry, () => 1)).toBe("srd_flame_tongue@c");
  });
  it("leaves an entry without bases as it is", () => {
    // Fails on a reference with a dangling seam for a plain item.
    expect(randomBaseRef({ id: "srd_rope" }, () => 0.5)).toBe("srd_rope");
    expect(randomBaseRef({ id: "srd_rope", bases: { items: [] } }, () => 0.5)).toBe("srd_rope");
  });
});
