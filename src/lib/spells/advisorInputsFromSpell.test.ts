import { describe, expect, it } from "vitest";
import { adviseLevelRange } from "./spellAdvisor";
import { advisorFieldsFromSpell, advisorInputsFromSpell, type AdvisorSpellFields } from "./advisorInputsFromSpell";

const spell = (over: Partial<AdvisorSpellFields> = {}): AdvisorSpellFields => ({
  damage_rolls: [{ dice: "8d6", type: "fire" }], healing_dice: null, attack_type: null, save_effect: null, aoe_shape: null, aoe_size: null,
  duration: "Instantaneous", concentration: false, ritual: false, ...over,
});

describe("advisorFieldsFromSpell: the save", () => {
  // Bug caught: a blank new spell read as "automatic" (no save), which weights 8d6 up to 35 instead of the table's 28.
  it("says nothing about the save when the form states none, so the card's own start applies", () => {
    expect(advisorFieldsFromSpell(spell())).not.toHaveProperty("saveType");
    const whole = advisorInputsFromSpell(spell());
    expect(whole?.saveType).toBe("save_for_half");
    expect(adviseLevelRange(whole!).factors.join(" ")).toContain("28");
  });
  // Bug caught: the fix over-correcting, so a form that really says automatic loses it.
  it("keeps automatic when the form says automatic", () => {
    expect(advisorFieldsFromSpell(spell({ attack_type: "automatic" })).saveType).toBe("automatic");
  });
});
