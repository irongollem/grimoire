import { describe, expect, it } from "vitest";
import { speciesGrantLevel } from "./speciesGrantLevel";

describe("speciesGrantLevel", () => {
  // Fighter 3 with 2 unspent levels is a level-5 character; its species spells are the level-3 ones.
  it("is the levels spent, summed across class rows", () => {
    expect(speciesGrantLevel([{ levels: 3 }])).toBe(3);
    expect(speciesGrantLevel([{ levels: 2 }, { levels: 1 }])).toBe(3);
  });

  // Bug caught: a classless character (no rows) read as level 0 and lost its level-1 species spells.
  it("is 1 for a classless character", () => {
    expect(speciesGrantLevel([])).toBe(1);
  });
});
