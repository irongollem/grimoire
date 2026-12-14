import { describe, expect, it } from "vitest";
import { combatantDescriptor } from "./combatantDescriptor";

const none = { hero: null, monster: null, isNpc: false };

describe("combatantDescriptor", () => {
  it("fails if a single-class hero loses the level", () => {
    expect(combatantDescriptor({ ...none, hero: { classLabel: "Wizard", level: 3 } })).toBe("Wizard 3");
  });

  it("fails if a multiclass hero gets the total level appended again", () => {
    expect(combatantDescriptor({ ...none, hero: { classLabel: "Fighter 4 / Wizard 3", level: 7 } })).toBe("Fighter 4 / Wizard 3");
  });

  it("fails if a classless hero's level starts with a stray space", () => {
    expect(combatantDescriptor({ ...none, hero: { classLabel: "", level: 2 } })).toBe("2");
  });

  it("fails if a monster's size is not capitalised or its type is dropped", () => {
    expect(combatantDescriptor({ ...none, monster: { size: "medium", monster_type: "humanoid" } })).toBe("Medium humanoid");
  });

  it("fails if an NPC without a monster block is not named one, or nothing is made up", () => {
    expect(combatantDescriptor({ ...none, isNpc: true })).toBe("NPC");
    expect(combatantDescriptor(none)).toBe("");
  });
});
