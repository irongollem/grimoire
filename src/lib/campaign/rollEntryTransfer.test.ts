import { describe, expect, it } from "vitest";
import { restoredRollEntries } from "./rollEntryTransfer";

describe("restoredRollEntries", () => {
  // Bug caught: a vault item with a base ("uuid@base") looked up whole, so the restored entry still names the old row.
  it("gives an item on a base the entry's new id and keeps the base", () => {
    const entries = [{ label: "Flame Tongue", ref: { kind: "item", id: "old-item@srd_longsword" } }];
    expect(restoredRollEntries(entries, new Map([["old-item", "new-item"]]))).toEqual([
      { label: "Flame Tongue", ref: { kind: "item", id: "new-item@srd_longsword" } },
    ]);
  });
});
