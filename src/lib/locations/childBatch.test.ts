import { describe, expect, it } from "vitest";
import { batchFrom, defaultChoice, planChildren, splitChildNames, type ChildChoice } from "./childBatch";

// Ten-Towns > Bryn Shander > Northlook; a Stables elsewhere; two Town Halls in other towns.
const places = [
  { id: "ten", name: "Ten-Towns", parent_id: null },
  { id: "bryn", name: "Bryn Shander", parent_id: "ten" },
  { id: "north", name: "Northlook", parent_id: "bryn" },
  { id: "stables", name: "Stables", parent_id: "ten" },
  { id: "hall-a", name: "Town Hall", parent_id: "ten" },
  { id: "hall-b", name: "Town Hall", parent_id: null },
];

describe("splitChildNames", () => {
  // Bug caught: a trailing comma or a name typed twice in another case made a blank or a duplicate place.
  it("splits on commas and new lines, trims, and drops blanks and repeats in any case", () => {
    expect(splitChildNames(" Town Hall, council hall,\nStables,, town hall ,")).toEqual(["Town Hall", "council hall", "Stables"]);
  });
});

describe("planChildren", () => {
  // Bug caught: a name already under this place was made again as a second Northlook.
  it("marks a name already under this place, in any case, as here", () => {
    const [plan] = planChildren("northlook", "bryn", places);
    expect(plan.here?.id).toBe("north");
    expect(defaultChoice(plan)).toBe("skip");
  });

  // Bug caught: the DM's existing Stables was duplicated instead of offered as a move (the bulk-create rule).
  it("offers an existing place of that name as a move first", () => {
    const [plan] = planChildren("Stables", "bryn", places);
    expect(plan.matches.map((p) => p.id)).toEqual(["stables"]);
    expect(defaultChoice(plan)).toBe("move:stables");
  });

  // Bug caught: with two Town Halls, one was picked silently, or a third was made without showing either.
  it("lists every place of that name, so the DM picks", () => {
    const [plan] = planChildren("Town Hall", "bryn", places);
    expect(plan.matches.map((p) => p.id)).toEqual(["hall-a", "hall-b"]);
  });

  // Bug caught: typing the parent's own name offered to move Ten-Towns under Bryn Shander, a loop.
  it("never offers this place or one above it as a move", () => {
    const plans = planChildren("Ten-Towns, Bryn Shander", "bryn", places);
    expect(plans.map((p) => [p.matches.length, p.here])).toEqual([[0, null], [0, null]]);
    expect(plans.map(defaultChoice)).toEqual(["new", "new"]);
  });
});

describe("batchFrom", () => {
  // Bug caught: the DM's "Leave out" or "New place" was ignored and the default went through.
  it("follows the DM's choice over the default, and the default where they made none", () => {
    const plans = planChildren("Council Hall, Stables, Town Hall, Northlook", "bryn", places);
    const choices = new Map<string, ChildChoice>([["Stables", "new"], ["Town Hall", "move:hall-b"], ["Council Hall", "skip"]]);
    expect(batchFrom(plans, choices)).toEqual({ create: ["Stables"], move: ["hall-b"] });
    expect(batchFrom(plans, new Map())).toEqual({ create: ["Council Hall"], move: ["stables", "hall-a"] });
  });
});
