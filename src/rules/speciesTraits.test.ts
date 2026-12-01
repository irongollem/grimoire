import { describe, expect, it } from "vitest";
import { featureMapOfDrafts, traitLevelsOf } from "./speciesTraits";

describe("featureMapOfDrafts", () => {
  // Bug caught: every trait listed at level 1 whatever the homebrewer set, so a level 3 spell was given to a level 1 character.
  it("lists each saved row at its draft's level, and at level 1 when the draft names none", () => {
    expect(featureMapOfDrafts([{ level: 3 }, {}, { level: 3 }, { level: 5 }], ["a", "b", "c", "d"])).toEqual({
      "1": ["b"],
      "3": ["a", "c"],
      "5": ["d"],
    });
  });

  it("is empty for no rows", () => {
    expect(featureMapOfDrafts([], [])).toEqual({});
  });
});

describe("traitLevelsOf", () => {
  // Bug caught: the editor reopening every trait at level 1, so the next save moved a level 5 trait down to level 1.
  it("gives each id the lowest level it is listed at and skips keys that are not levels", () => {
    const levels = traitLevelsOf({ "5": ["a", "b"], "1": ["b"], x: ["c"], "0": ["d"] });
    expect(levels.get("a")).toBe(5);
    expect(levels.get("b")).toBe(1);
    expect(levels.has("c")).toBe(false);
    expect(levels.has("d")).toBe(false);
  });

  it("reads nothing from no map", () => {
    expect(traitLevelsOf(null).size).toBe(0);
  });
});
