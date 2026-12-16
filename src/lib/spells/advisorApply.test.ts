import { describe, expect, it } from "vitest";
import { advisorFormWrites, advisorLevelOf } from "./advisorApply";
import type { AdvisorInputs } from "./spellAdvisor";

const inputs = (over: Partial<AdvisorInputs> = {}): AdvisorInputs => ({
  effectType: "damage", effectIntensity: "moderate", damageDice: "8d6", targetingMode: "single", saveType: "save_for_half",
  durationTier: "instantaneous", hasSecondaryEffect: false, requiresConcentration: false, isRitual: false, ...over,
});
const none = { aoeShape: "", aoeSize: "" };
const ALL = ["effectType", "damageDice", "targetingMode", "saveType", "requiresConcentration", "isRitual", "school"] as const;

describe("advisorLevelOf", () => {
  // Bug caught: Apply writing the low end of a range (or the high end) instead of the middle the old Apply used.
  it("takes the middle of the range, rounding down", () => {
    expect(advisorLevelOf({ suggestedMin: 2, suggestedMax: 5 })).toBe(3);
    expect(advisorLevelOf({ suggestedMin: 0, suggestedMax: 1 })).toBe(0);
  });
  // Bug caught: a level outside 0 to 9 reaching the form's level field.
  it("keeps to the levels a spell can have", () => {
    expect(advisorLevelOf({ suggestedMin: 9, suggestedMax: 12 })).toBe(9);
    expect(advisorLevelOf({ suggestedMin: -2, suggestedMax: -1 })).toBe(0);
  });
});

describe("advisorFormWrites", () => {
  // Bug caught: a healing spell keeping a stale damage roll (it would then read as damage).
  it("moves healing dice to the healing field and clears damage", () => {
    const w = advisorFormWrites(inputs({ effectType: "healing", damageDice: "3d8 + 5" }), none, ALL);
    expect(w.healingDice).toBe("3d8 + 5");
    expect(w.damageRolls).toEqual([]);
  });
  // Bug caught: a damage spell with no dice yet wiping the rolls the form already holds.
  it("leaves the damage rolls alone when a damage spell has no dice", () => {
    expect(advisorFormWrites(inputs({ damageDice: "" }), none, ALL).damageRolls).toBeUndefined();
  });
  // Bug caught: a control spell keeping the damage it no longer has.
  it("clears damage and healing for a control effect", () => {
    const w = advisorFormWrites(inputs({ effectType: "control" }), none, ALL);
    expect(w.damageRolls).toEqual([]);
    expect(w.healingDice).toBe("");
  });
  // Bug caught: an area hint overwriting a shape and size the DM already chose.
  it("keeps the form's own area and only fills a missing one", () => {
    expect(advisorFormWrites(inputs({ targetingMode: "aoe_large" }), { aoeShape: "cube", aoeSize: "40 feet" }, ALL)).toMatchObject({ aoeShape: "cube", aoeSize: "40 feet" });
    expect(advisorFormWrites(inputs({ targetingMode: "aoe_large" }), none, ALL)).toMatchObject({ aoeShape: "sphere", aoeSize: "30-foot radius" });
  });
  // Bug caught: a single-target spell keeping an area from before.
  it("clears the area for single-target modes", () => {
    expect(advisorFormWrites(inputs(), { aoeShape: "cone", aoeSize: "15" }, ALL)).toMatchObject({ aoeShape: "", aoeSize: "" });
  });
  // Bug caught: half and negates swapped, or an attack roll leaving a stale save effect.
  it("maps the save choice to the attack type and save effect", () => {
    expect(advisorFormWrites(inputs({ saveType: "save_negates" }), none, ALL)).toMatchObject({ attackType: "save", saveEffect: "negates" });
    expect(advisorFormWrites(inputs({ saveType: "save_for_half" }), none, ALL)).toMatchObject({ attackType: "save", saveEffect: "half" });
    expect(advisorFormWrites(inputs({ saveType: "attack_roll" }), none, ALL)).toMatchObject({ attackType: "ranged_spell", saveEffect: "", saveAttribute: "" });
    expect(advisorFormWrites(inputs({ saveType: "automatic" }), none, ALL)).toMatchObject({ attackType: "automatic", saveEffect: "" });
  });
  // Bug caught: concentration and ritual not reaching the form.
  it("carries concentration and ritual", () => {
    expect(advisorFormWrites(inputs({ requiresConcentration: true, isRitual: true }), none, ALL)).toMatchObject({ concentration: true, ritual: true });
  });
});

describe("advisorFormWrites: only what the card changed", () => {
  // Bug caught: Apply writing the card's stale copy of a field over what the DM edited in the form meanwhile.
  it("writes nothing for a field the card did not change", () => {
    expect(advisorFormWrites(inputs({ requiresConcentration: true, isRitual: true, saveType: "attack_roll", targetingMode: "aoe_large" }), none, [])).toEqual({});
  });
  // Bug caught: a blank form's attack type set to a save on Apply though the DM never touched the save on the card.
  it("leaves the attack type alone unless the save changed", () => {
    expect(advisorFormWrites(inputs({ saveType: "save_for_half", damageDice: "8d6" }), none, ["damageDice"])).not.toHaveProperty("attackType");
    expect(advisorFormWrites(inputs({ saveType: "save_negates" }), none, ["saveType"])).toMatchObject({ attackType: "save", saveEffect: "negates" });
  });
  // Bug caught: concentration and ritual written together, so changing one clobbers the other's form edit.
  it("writes concentration and ritual each on its own", () => {
    const w = advisorFormWrites(inputs({ requiresConcentration: true, isRitual: true }), none, ["isRitual"]);
    expect(w).toEqual({ ritual: true });
  });
  // Bug caught: the dice rewritten from the card's copy when only the effect kind was meant to change, or not at all when only the dice changed.
  it("rewrites the damage when either the effect or its dice changed", () => {
    expect(advisorFormWrites(inputs(), none, ["damageDice"])).toHaveProperty("damageRolls");
    expect(advisorFormWrites(inputs({ effectType: "control" }), none, ["effectType"])).toMatchObject({ damageRolls: [], healingDice: "" });
  });
});

