import { describe, expect, it } from "vitest";
import { assembleDamage, dieRuleNotes, dieRulesFor, unarmedDamageBase, unarmedDamageText } from "./damageRoll";
import { rollDice } from "@/lib/dice/dice";

describe("assembleDamage", () => {
  it("rolls the weapon alone with its modifier", () => {
    const r = assembleDamage({ base: "1d8", modifier: 3, riders: [], critical: false });
    expect(r.counts).toEqual({ 8: 1 });
    expect(r.modifier).toBe(3);
    expect(r.parts).toEqual(["1d8", "+3"]);
  });

  it("adds a Sneak Attack to a rapier hit", () => {
    const r = assembleDamage({ base: "1d8", modifier: 3, riders: [{ dice: "3d6" }], critical: false });
    expect(r.counts).toEqual({ 8: 1, 6: 3 });
    expect(r.modifier).toBe(3);
  });

  // PHB 2014 / 2024 PHB "Critical Hits": roll all of the attack's damage dice twice; the modifier is added once
  it("doubles the weapon die and the Sneak Attack dice on a critical hit, not the modifier", () => {
    const r = assembleDamage({ base: "1d8", modifier: 3, riders: [{ dice: "3d6" }], critical: true });
    expect(r.counts).toEqual({ 8: 2, 6: 6 });
    expect(r.modifier).toBe(3);
    expect(r.parts).toEqual(["2d8", "6d6", "+3"]);
  });

  it("adds a flat rider such as Rage to the modifier, once, even on a critical hit", () => {
    const r = assembleDamage({ base: "1d12", modifier: 4, riders: [{ dice: "+2" }], critical: true });
    expect(r.counts).toEqual({ 12: 2 });
    expect(r.modifier).toBe(6);
  });

  it("a negative ability modifier is subtracted and shown with its sign", () => {
    const r = assembleDamage({ base: "1d6", modifier: -1, riders: [], critical: false });
    expect(r.modifier).toBe(-1);
    expect(r.parts).toEqual(["1d6", "-1"]);
  });

  it("keeps a modifier written inside the base expression", () => {
    const r = assembleDamage({ base: "1d6+1", modifier: 2, riders: [], critical: false });
    expect(r.modifier).toBe(3);
  });

  it("merges the same die from the weapon and a rider", () => {
    const r = assembleDamage({ base: "1d8", modifier: 0, riders: [{ dice: "2d8" }], critical: false });
    expect(r.counts).toEqual({ 8: 3 });
    expect(r.parts).toEqual(["3d8"]);
  });

  it("refuses an expression it cannot read", () => {
    expect(() => assembleDamage({ base: "sword", modifier: 0, riders: [], critical: false })).toThrow();
  });

  it("assembles a flat, dice-less roll as a modifier only, and rolling it throws no dice", () => {
    const r = assembleDamage({ base: "0", modifier: 3, riders: [], critical: false });
    expect(r.counts).toEqual({});
    expect(r.modifier).toBe(3);
    expect(r.parts).toEqual(["+3"]);
    expect(rollDice({}, 3).total).toBe(3);
  });
});

describe("unarmedDamageBase", () => {
  // PHB 2014 and 2024 "Unarmed Strike": 1 + Strength modifier, with no floor of 1; "Martial Arts": the die plus Strength or Dexterity
  it("is 1 plus Strength with no dice: Strength 8 deals 0, and a lower one never heals", () => {
    expect(unarmedDamageBase({ strMod: 3, dexMod: 0, martialArtsDie: null })).toEqual({ base: "0", modifier: 4 });
    expect(unarmedDamageBase({ strMod: -1, dexMod: 0, martialArtsDie: null })).toEqual({ base: "0", modifier: 0 });
    expect(unarmedDamageBase({ strMod: -2, dexMod: 0, martialArtsDie: null })).toEqual({ base: "0", modifier: 0 });
  });

  it("uses the Martial Arts die with the better of Strength and Dexterity, however the die is written", () => {
    expect(unarmedDamageBase({ strMod: 0, dexMod: 3, martialArtsDie: "d6" })).toEqual({ base: "1d6", modifier: 3 });
    expect(unarmedDamageBase({ strMod: 2, dexMod: 1, martialArtsDie: "1d8" })).toEqual({ base: "1d8", modifier: 2 });
  });
});

describe("unarmedDamageText", () => {
  it("shows the number an Unarmed Strike deals (the button once read only 'bludgeoning')", () => {
    expect(unarmedDamageText(unarmedDamageBase({ strMod: 2, dexMod: 0, martialArtsDie: null }))).toBe("3");
    expect(unarmedDamageText(unarmedDamageBase({ strMod: -1, dexMod: 0, martialArtsDie: null }))).toBe("0");
    expect(unarmedDamageText(unarmedDamageBase({ strMod: 0, dexMod: 3, martialArtsDie: "d6" }))).toBe("1d6 + 3");
    expect(unarmedDamageText({ base: "1d6", modifier: -1 })).toBe("1d6 − 1");
  });
});

describe("dieRulesFor", () => {
  const gwf2014 = { weapon: { rerollUpTo: 2, treatBelowAs: null }, all: { rerollUpTo: null, treatBelowAs: null } };
  const gwf2024 = { weapon: { rerollUpTo: null, treatBelowAs: null }, all: { rerollUpTo: null, treatBelowAs: 3 } };

  // RULE Great Weapon Fighting 2014 (SRD 5.1) with Sage Advice: the weapon's own dice, not a rider's. Bug caught: Sneak Attack-sized riders (6d6) rerolled with the greatsword's 2d6.
  it("covers only the weapon's own dice, the first of their size, when the rule is on the weapon", () => {
    const damage = assembleDamage({ base: "2d6", modifier: 3, riders: [{ dice: "3d6" }], critical: false });
    expect(dieRulesFor(gwf2014, "2d6", damage.counts, false)).toEqual([{ sides: 6, count: 2, rerollUpTo: 2 }]);
  });
  // RULE critical hits (PHB 2014 "Critical Hits"): the weapon's dice are rolled twice, and each is a damage die for the style. Bug caught: only the first two of four dice covered.
  it("covers the doubled weapon dice of a critical hit", () => {
    const damage = assembleDamage({ base: "2d6", modifier: 0, riders: [{ dice: "1d8" }], critical: true });
    expect(dieRulesFor(gwf2014, "2d6", damage.counts, true)).toEqual([{ sides: 6, count: 4, rerollUpTo: 2 }]);
  });
  // RULE Great Weapon Fighting 2024 (SRD 5.2): "any damage die". Bug caught: the floor limited to the weapon's dice.
  it("covers every die of that size when the rule is on every die", () => {
    const damage = assembleDamage({ base: "1d12", modifier: 0, riders: [{ dice: "2d6" }, { dice: "1d12" }], critical: false });
    expect(dieRulesFor(gwf2024, "1d12", damage.counts, false)).toEqual([{ sides: 6, count: 2, minFace: 3 }, { sides: 12, count: 2, minFace: 3 }]);
  });
  it("gives no rule for no feature, and words the rules for a physical roll", () => {
    const none = { weapon: { rerollUpTo: null, treatBelowAs: null }, all: { rerollUpTo: null, treatBelowAs: null } };
    expect(dieRulesFor(none, "2d6", { 6: 2 }, false)).toEqual([]);
    expect(dieRuleNotes(none)).toEqual([]);
    expect(dieRuleNotes(gwf2014)).toEqual(["Reroll a die of 2 or less once on the weapon's own dice and type the new face."]);
    expect(dieRuleNotes(gwf2024)).toEqual(["Count a die below 3 as 3 on every damage die."]);
  });
});
