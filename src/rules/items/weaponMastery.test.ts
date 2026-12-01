import { describe, expect, it } from "vitest";
import { hasWeaponMastery, withWeaponMastery } from "./weaponMastery";

describe("hasWeaponMastery", () => {
  // RULE Weapon Mastery (PHB 2024): by kind of weapon. Bug caught: a Flame Tongue on a longsword ("x@srd_longsword") missed because only its own id was looked for.
  it("counts an entry on a base by the kind it is on", () => {
    expect(hasWeaponMastery(["srd_longsword"], "x@srd_longsword")).toBe(true);
  });
  // Bug caught: the base match reading any entry's base, so another weapon's base gave this one a mastery.
  it("does not count another kind's base", () => {
    expect(hasWeaponMastery(["srd_longsword"], "x@srd_rapier")).toBe(false);
    expect(hasWeaponMastery(["srd_rapier"], "x@srd_longsword")).toBe(false);
  });
  it("counts a plain item by its own id, and an entry stored by its own id", () => {
    expect(hasWeaponMastery(["srd_rapier"], "srd_rapier")).toBe(true);
    expect(hasWeaponMastery(["srd_longsword"], "srd_rapier")).toBe(false);
    expect(hasWeaponMastery(["x"], "x@srd_longsword")).toBe(true);
  });
});

describe("withWeaponMastery", () => {
  // Bug caught: choosing a mastery on a magic entry storing the entry's id (a kind nobody else holds) instead of the kind's.
  it("stores the base id for an entry on a base, and the own id for a plain item", () => {
    expect(withWeaponMastery(["a"], "x@srd_longsword", true)).toEqual(["a", "srd_longsword"]);
    expect(withWeaponMastery([], "srd_rapier", true)).toEqual(["srd_rapier"]);
  });
  // Bug caught: toggling off leaving the stored id behind, so the chip stayed ticked.
  it("removes whichever of the item's ids is stored", () => {
    expect(withWeaponMastery(["a", "srd_longsword"], "x@srd_longsword", false)).toEqual(["a"]);
    expect(withWeaponMastery(["a", "x"], "x@srd_longsword", false)).toEqual(["a"]);
    expect(withWeaponMastery(["a", "srd_rapier"], "srd_rapier", false)).toEqual(["a"]);
  });
});
