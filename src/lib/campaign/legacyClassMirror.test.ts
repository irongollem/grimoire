import { describe, expect, it } from "vitest";
import { membersLosingTheirClass } from "./legacyClassMirror";

describe("membersLosingTheirClass", () => {
  // Fails if the row lookup is dropped: a character with class rows would be reported as losing its class.
  it("does not name a character whose class survives as a row", () => {
    expect(membersLosingTheirClass([{ id: "pm-1", name: "Brannor", class: "Wizard" }], [{ party_member_id: "pm-1" }])).toEqual([]);
  });

  // Fails if the check is dropped: the character would be restored with no class at all.
  it("names a character that had a class column and no class row", () => {
    expect(membersLosingTheirClass([{ id: "pm-1", name: "Brannor", class: "Wizard" }], [{ party_member_id: "pm-2" }])).toEqual(["Brannor"]);
  });

  // Fails if blank counts as a class: a deliberately classless character would block every restore.
  it("lets a character without a class through", () => {
    expect(membersLosingTheirClass([
      { id: "pm-1", name: "A", class: "" },
      { id: "pm-2", name: "B", class: "  " },
      { id: "pm-3", name: "C", class: null },
      { id: "pm-4", name: "D" },
    ], [])).toEqual([]);
  });
});
