import { describe, expect, it } from "vitest";
import { partyLine } from "./partyLine";
import type { Companion } from "@/types/companion.types";

const hero = (id: string, level: number) => ({ id, name: id, level });
const companion = (id: string, type: Companion["companion_type"] = "ally") => ({ id, name: id, companion_type: type });

describe("partyLine", () => {
  it("names who is benched, heroes and companions alike", () => {
    const line = partyLine([hero("Ann", 3), hero("Bo", 3)], [companion("Pip"), companion("Oake")], ["Ann"], ["Oake"]);
    expect(line.companions).toEqual(["Oake"]);
    expect(line.benched).toEqual(["Bo", "Pip"]);
  });

  it("spans mixed levels instead of printing one of them", () => {
    expect(partyLine([hero("a", 4), hero("b", 2), hero("c", 3)], [], ["a", "b", "c"], []).levels).toBe("levels 2 to 4");
  });

  it("reads the level from those who join only", () => {
    expect(partyLine([hero("a", 3), hero("b", 9)], [], ["a"], []).levels).toBe("level 3");
  });

  it("never lists a pet, joining or benched", () => {
    const line = partyLine([], [companion("Mog", "pet"), companion("Tib", "pet")], [], ["Mog"]);
    expect(line.companions).toEqual([]);
    expect(line.benched).toEqual([]);
  });
});
