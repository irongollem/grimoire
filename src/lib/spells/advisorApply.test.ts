import { describe, expect, it } from "vitest";
import { advisorFormWrites, advisorLevelOf } from "./advisorApply";
import type { AdvisorInputs } from "./spellAdvisor";

const inputs = (over: Partial<AdvisorInputs> = {}): AdvisorInputs => ({
  effectType: "damage", effectIntensity: "moderate", damageDice: "8d6", targetingMode: "single", saveType: "save_for_half",
  durationTier: "instantaneous", hasSecondaryEffect: false, requiresConcentration: false, isRitual: false, ...over,
});
const none = { aoeShape: "", aoeSize: "" };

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
    const w = advisorFormWrites(inputs({ effectType: "healing", damageDice: "3d8 + 5" }), none);
    expect(w.healingDice).toBe("3d8 + 5");
    expect(w.damageRolls).toEqual([]);
  });
  // Bug caught: a damage spell with no dice yet wiping the rolls the form already holds.
  it("leaves the damage rolls alone when a damage spell has no dice", () => {
    expect(advisorFormWrites(inputs({ damageDice: "" }), none).damageRolls).toBeUndefined();
  });
  // Bug caught: a control spell keeping the damage it no longer has.
  it("clears damage and healing for a control effect", () => {
    const w = advisorFormWrites(inputs({ effectType: "control" }), none);
    expect(w.damageRolls).toEqual([]);
    expect(w.healingDice).toBe("");
  });
  // Bug caught: an area hint overwriting a shape and size the DM already chose.
  it("keeps the form's own area and only fills a missing one", () => {
    expect(advisorFormWrites(inputs({ targetingMode: "aoe_large" }), { aoeShape: "cube", aoeSize: "40 feet" })).toMatchObject({ aoeShape: "cube", aoeSize: "40 feet" });
    expect(advisorFormWrites(inputs({ targetingMode: "aoe_large" }), none)).toMatchObject({ aoeShape: "sphere", aoeSize: "30-foot radius" });
  });
  // Bug caught: a single-target spell keeping an area from before.
  it("clears the area for single-target modes", () => {
    expect(advisorFormWrites(inputs(), { aoeShape: "cone", aoeSize: "15" })).toMatchObject({ aoeShape: "", aoeSize: "" });
  });
  // Bug caught: half and negates swapped, or an attack roll leaving a stale save effect.
  it("maps the save choice to the attack type and save effect", () => {
    expect(advisorFormWrites(inputs({ saveType: "save_negates" }), none)).toMatchObject({ attackType: "save", saveEffect: "negates" });
    expect(advisorFormWrites(inputs({ saveType: "save_for_half" }), none)).toMatchObject({ attackType: "save", saveEffect: "half" });
    expect(advisorFormWrites(inputs({ saveType: "attack_roll" }), none)).toMatchObject({ attackType: "ranged_spell", saveEffect: "", saveAttribute: "" });
    expect(advisorFormWrites(inputs({ saveType: "automatic" }), none)).toMatchObject({ attackType: "automatic", saveEffect: "" });
  });
  // Bug caught: concentration and ritual not reaching the form.
  it("carries concentration and ritual", () => {
    expect(advisorFormWrites(inputs({ requiresConcentration: true, isRitual: true }), none)).toMatchObject({ concentration: true, ritual: true });
  });
});
