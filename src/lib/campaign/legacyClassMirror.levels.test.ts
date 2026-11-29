import { describe, expect, it } from "vitest";
import { withoutDroppedLevel } from "./legacyClassMirror";

// A backup written before `party_members.level` was dropped must restore without that column (the insert is refused with
// it) and without losing the levels no class row accounts for.
const classes = [
  { party_member_id: "m1", levels: 4 },
  { party_member_id: "m1", levels: 1 },
  { party_member_id: "other", levels: 9 },
];

describe("withoutDroppedLevel", () => {
  it("strips level and holds the levels no class row accounts for as unspent", () => {
    expect(withoutDroppedLevel({ id: "m1", name: "Ayla", level: 7 }, classes)).toEqual({ id: "m1", name: "Ayla", unspent_levels: 2 });
  });

  it("holds nothing unspent when the class rows add up to the level", () => {
    expect(withoutDroppedLevel({ id: "m1", level: 5 }, classes)).toEqual({ id: "m1", unspent_levels: 0 });
  });

  it("never goes negative when the class rows exceed the old level", () => {
    expect(withoutDroppedLevel({ id: "m1", level: 3 }, classes)).toEqual({ id: "m1", unspent_levels: 0 });
  });

  it("holds the whole level of a classless character, counting no other character's rows", () => {
    expect(withoutDroppedLevel({ id: "m2", level: 6 }, classes)).toEqual({ id: "m2", unspent_levels: 6 });
  });

  it("caps the unspent levels at 20", () => {
    expect(withoutDroppedLevel({ id: "m2", level: 25 }, [])).toEqual({ id: "m2", unspent_levels: 20 });
  });

  it("returns a row written since, with no level, as it is", () => {
    const row = { id: "m1", unspent_levels: 3 };
    expect(withoutDroppedLevel(row, classes)).toBe(row);
  });

  it("keeps its own unspent_levels when a row carries both", () => {
    expect(withoutDroppedLevel({ id: "m1", level: 9, unspent_levels: 1 }, classes)).toEqual({ id: "m1", unspent_levels: 1 });
  });

  it("refuses a level that is not a number rather than inventing one", () => {
    expect(() => withoutDroppedLevel({ id: "m1", name: "Ayla", level: null }, classes)).toThrow(/Ayla/);
  });
});
