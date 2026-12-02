import { describe, expect, it } from "vitest";
import { effectiveAbilityScores, savingThrowEntries, savingThrowShown } from "./characterChecks";
import { saveRollMode } from "./combat/savingThrow";
import type { Sourced } from "../systems/dnd5e/engine/effects.types";

const member = { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 10, proficiency_bonus: 3, saving_throw_proficiencies: ["int", "wis"] as const };

describe("effectiveAbilityScores", () => {
  it("is a flat ten of each with no member", () => {
    expect(effectiveAbilityScores(null, { active: false, statBlock: null })).toEqual({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 });
  });
  it("keeps the character's own scores out of a form", () => {
    expect(effectiveAbilityScores(member, { active: false, statBlock: { str: 20, dex: 20, con: 20 } }).str).toBe(8);
  });
  it("keeps them while the form's stat block is unknown", () => {
    expect(effectiveAbilityScores(member, { active: true, statBlock: null }).str).toBe(8);
  });
  it("takes the beast's physical scores and keeps the mental ones", () => {
    expect(effectiveAbilityScores(member, { active: true, statBlock: { str: 18, dex: 12, con: 16 } })).toEqual({
      str: 18, dex: 12, con: 16, int: 16, wis: 10, cha: 10,
    });
  });
});

describe("effectiveAbilityScores with effects", () => {
  const amulet: Sourced = { effect: { kind: "ability_score", ability: "con", op: "at_least", value: 19 }, source: { kind: "item", id: "amulet", label: "Amulet of Health" } };
  const noForm = { active: false, statBlock: null };
  // Bug: passing effects changed callers who pass none.
  it("is unchanged without effects", () => {
    expect(effectiveAbilityScores(member, noForm)).toEqual(effectiveAbilityScores(member, noForm, []));
    expect(effectiveAbilityScores(member, noForm).con).toBe(12);
  });
  // Bug: the amulet was never applied to the stored score.
  it("lifts Constitution to 19 under an amulet and leaves the rest", () => {
    expect(effectiveAbilityScores(member, noForm, [amulet])).toEqual({ str: 8, dex: 14, con: 19, int: 16, wis: 10, cha: 10 });
  });
  // Bug: the amulet beat the beast's own body, so a Wild Shaped druid kept Con 19 in a wolf with Con 12.
  it("lets a Wild Shape form's Constitution win over the amulet", () => {
    expect(effectiveAbilityScores(member, { active: true, statBlock: { str: 18, dex: 12, con: 11 } }, [amulet]).con).toBe(11);
  });
  // Bug: an effect with a when, handed in without a subject to answer it, applied unconditionally.
  it("skips an effect that asks something when nobody can answer", () => {
    const rage: Sourced = { ...amulet, effect: { ...amulet.effect, when: { toggle: "attuned_glow" } } };
    expect(effectiveAbilityScores(member, noForm, [rage]).con).toBe(12);
  });
  // Bug: the subject handed in was dropped, so a gated effect never applied even with its toggle on.
  it("answers an effect's when from the subject it is given", () => {
    const rage: Sourced = { ...amulet, effect: { ...amulet.effect, when: { toggle: "glow" } } };
    const on = { level: 5, proficiencyBonus: 3, abilityScores: member, conditions: [], features: [], armor: "none" as const, shield: null, toggles: ["glow"], speeds: {}, senses: {}, size: "medium" as const };
    expect(effectiveAbilityScores(member, noForm, [rage], on).con).toBe(19);
  });
});

describe("savingThrowEntries", () => {
  it("is undefined with no member", () => {
    expect(savingThrowEntries(null, { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 })).toBeUndefined();
  });
  it("adds proficiency only to proficient saves", () => {
    const saves = savingThrowEntries({ ...member, saving_throw_proficiencies: ["int", "wis"] }, effectiveAbilityScores(member, { active: false, statBlock: null }));
    expect(saves?.int).toEqual({ bonus: 6, proficient: true });
    expect(saves?.str).toEqual({ bonus: -1, proficient: false });
    expect(saves?.wis).toEqual({ bonus: 3, proficient: true });
  });
  it("reads the scores in effect, so a beast's Strength moves the Strength save", () => {
    const scores = effectiveAbilityScores(member, { active: true, statBlock: { str: 18, dex: 12, con: 16 } });
    expect(savingThrowEntries({ ...member, saving_throw_proficiencies: [] }, scores)?.str.bonus).toBe(4);
  });
});

describe("an item's bonus to a save", () => {
  const ring: Sourced = {
    effect: { kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }] },
    source: { kind: "item", id: "ring#0", label: "Ring of Protection" },
  };
  const scores = effectiveAbilityScores(member, { active: false, statBlock: null });

  // Bug caught: the item bonus was also added to the sheet's entry, so a save rolled as entry + engine answer counted a Ring of Protection twice.
  it("is in the engine's answer and not in the sheet's entry, so the roll counts it once", () => {
    const entry = savingThrowEntries({ ...member, saving_throw_proficiencies: [...member.saving_throw_proficiencies] }, scores)?.wis;
    const answer = saveRollMode({ creature: { conditions: [], items: [ring] }, ability: "wis", ruleset: "2014" });
    expect(entry?.bonus).toBe(3); // Wis 10 (+0) and proficiency 3
    expect(answer.bonus).toBe(1);
    expect((entry?.bonus ?? 0) + answer.bonus).toBe(4);
  });

  it("is shown as the entry plus the answer, which is the number rolled", () => {
    const entry = savingThrowEntries({ ...member, saving_throw_proficiencies: [...member.saving_throw_proficiencies] }, scores)!.wis;
    const answer = saveRollMode({ creature: { conditions: [], items: [ring] }, ability: "wis", ruleset: "2014" });
    expect(savingThrowShown(entry, answer)).toBe(4);
    expect(savingThrowShown(entry, saveRollMode({ creature: { conditions: [] }, ability: "wis", ruleset: "2014" }))).toBe(3);
  });
});
