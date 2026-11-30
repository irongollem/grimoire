import { describe, expect, it } from "vitest";
import { armorDemands, armorText } from "./armorText";

describe("armorText", () => {
  // Bug caught: a capped Dex printed as plain "+ Dex" (so medium armour read as light) or a heavy armour printed a Dex it ignores.
  it("words how Dex applies: not at all, fully, or up to a cap", () => {
    expect(armorText({ kind: "body", category: "heavy", base: 18, dex: "none" })).toBe("18");
    expect(armorText({ kind: "body", category: "light", base: 11, dex: "full" })).toBe("11 + Dex");
    expect(armorText({ kind: "body", category: "medium", base: 14, dex: 2 })).toBe("14 + Dex (max 2)");
    expect(armorText({ kind: "body", category: "medium", base: 14, dex: 0 })).toBe("14 + Dex (max 0)");
  });

  it("words a shield as the bonus it adds, and nothing for no armour", () => {
    expect(armorText({ kind: "shield", bonus: 2 })).toBe("+2");
    expect(armorText({ kind: "shield", bonus: -1 })).toBe("-1");
    expect(armorText(null)).toBe("");
  });
});

describe("armorDemands", () => {
  // Bug caught: plate's sheet printing only "18", so nobody learns why Stealth rolls at disadvantage.
  it("names the Strength an armour asks and its Stealth disadvantage, only where it has them", () => {
    expect(armorDemands({ kind: "body", category: "heavy", base: 18, dex: "none", strength: 15, stealth_disadvantage: true })).toEqual(["Strength 15", "Disadvantage on Stealth"]);
    expect(armorDemands({ kind: "body", category: "light", base: 11, dex: "full" })).toEqual([]);
    expect(armorDemands({ kind: "shield", bonus: 2 })).toEqual([]);
    expect(armorDemands(null)).toEqual([]);
  });
});
