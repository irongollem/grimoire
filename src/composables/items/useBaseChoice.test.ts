import { describe, expect, it } from "vitest";
import { ref } from "vue";
import { useBaseChoice } from "./useBaseChoice";

const entries = [
  { id: "srd_rope" },
  { id: "srd_flame_tongue", bases: { items: [{ item: "srd_longsword" }, { item: "srd_greatsword" }] } },
];

describe("useBaseChoice", () => {
  it("has no reference for an entry with bases until one is chosen", () => {
    // Fails on a picker that adds the bare entry (the database refuses it).
    const picked = ref("srd_flame_tongue");
    const c = useBaseChoice(picked, entries);
    expect(c.needsBase.value).toBe(true);
    expect(c.reference.value).toBeNull();
    c.chosen.value = "srd_flame_tongue@srd_greatsword";
    expect(c.reference.value).toBe("srd_flame_tongue@srd_greatsword");
  });
  it("is complete at once for an entry without bases", () => {
    // Fails on a base step that blocks every ordinary item.
    const c = useBaseChoice(ref("srd_rope"), entries);
    expect(c.needsBase.value).toBe(false);
    expect(c.reference.value).toBe("srd_rope");
  });
  it("forgets the base when another entry is picked", async () => {
    // Fails on a base carried over to the next entry.
    const picked = ref("srd_flame_tongue");
    const c = useBaseChoice(picked, entries);
    c.chosen.value = "srd_flame_tongue@srd_longsword";
    picked.value = "srd_rope";
    await Promise.resolve();
    expect(c.baseId.value).toBeNull();
    expect(c.reference.value).toBe("srd_rope");
  });
  it("lets an open choice stand for any base", () => {
    // Fails on a recipe ingredient forced to name a base.
    const c = useBaseChoice(ref("srd_flame_tongue"), entries, true);
    expect(c.needsBase.value).toBe(false);
    expect(c.reference.value).toBe("srd_flame_tongue");
  });
  it("is empty with nothing picked", () => {
    // Fails on an add button enabled over an empty picker.
    expect(useBaseChoice(ref(""), entries).reference.value).toBeNull();
  });
});
