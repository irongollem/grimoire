import { describe, expect, it, vi } from "vitest";
import type { PlayerSheetRow } from "../../../../src/rules/fight/playerSheet";
import type { EngineFeature } from "../../../../src/systems/dnd5e/engine/subject.types";
import { grantedOf, sheetsOf } from "../../../../src/test/playerSheets";
import type { PendingRoll } from "./playerRoll";
import { boundedFloor, ownFloor, trustedFloor } from "./rollFloor";

const row = (over: Partial<PlayerSheetRow> = {}): PlayerSheetRow => ({
  id: "pm1", ruleset: "2014", class_choices: {}, rule_effects: [],
  str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, saving_throw_proficiencies: [], wildshape_state: null, speed: 30, levels_spent: 11, custom_attacks: [], spell_slots: [], resources_used: {},
  ...over,
});
// Reliable Talent (PHB 2014 Rogue 11): a roll of 9 or lower on a check made with a proficient skill counts as 10.
const RELIABLE: EngineFeature = { feature: { id: "rt", name: "Reliable Talent" }, mechanics: { passive: [{ kind: "d20_floor", test: { roll: "check" }, min_die: 10 }] } };
const PROFICIENT_ONLY: EngineFeature = { feature: { id: "rt", name: "Reliable Talent" }, mechanics: { passive: [{ kind: "d20_floor", test: { roll: "check", skills: ["stealth"] }, min_die: 10 }] } };
const check = (over: Partial<PendingRoll> = {}): PendingRoll => ({ label: "Dexterity (Stealth)", kind: "check", ability: "dex", skill: "stealth", dc: 15, ...over });
const held = (...features: EngineFeature[]) => sheetsOf({ members: [row({ skill_proficiencies: { stealth: "proficient" } })], inventory: [], items: [], beasts: [], casting: { spells: [], classes: [], definitions: { system: [], custom: [], subclasses: [] } }, granted: { pm1: grantedOf(...features) } });

describe("ownFloor", () => {
  // Bug caught: the server took the client's floor, so floor 20 passed every DC; it must come from the character's own features.
  it("is the floor the character's features give the roll, and none for a character with no such feature", () => {
    expect(ownFloor(held(RELIABLE), "pm1", check())).toBe(10);
    expect(ownFloor(held(), "pm1", check())).toBeNull();
  });

  // Bug caught: a floor meant for one skill was granted to every roll.
  it("does not give a floor to a roll its feature does not cover", () => {
    expect(ownFloor(held(PROFICIENT_ONLY), "pm1", check())).toBe(10);
    expect(ownFloor(held(PROFICIENT_ONLY), "pm1", check({ skill: "athletics", ability: "str", label: "Strength (Athletics)" }))).toBeNull();
    expect(ownFloor(held(PROFICIENT_ONLY), "pm1", check({ kind: "save", skill: null, label: "Dexterity saving throw" }))).toBeNull();
  });

  it("is none for a character whose sheet was not read", () => {
    expect(ownFloor(held(RELIABLE), "someone-else", check())).toBeNull();
  });
});

describe("boundedFloor", () => {
  // Bug caught: floor 20 sent by the page counted in full.
  it.each([
    [20, 10, 10],
    [10, 10, 10],
    [5, 10, 5],
    [10, null, undefined],
    [undefined, 10, undefined],
  ] as const)("a claimed %s against the character's %s counts as %s", (claimed, own, expected) => {
    expect(boundedFloor(claimed, own)).toBe(expected);
  });
});

describe("trustedFloor", () => {
  // Bug caught: the character's rows were read on every roll, though the answer carried no floor to check.
  it("reads nothing when the answer carries no floor, or the conversation has no character", async () => {
    const load = vi.fn();
    expect(await trustedFloor(load, "pm1", check(), undefined)).toBeUndefined();
    expect(await trustedFloor(load, null, check(), 20)).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
  });

  it("caps the claimed floor at what the character has", async () => {
    expect(await trustedFloor(async () => held(RELIABLE), "pm1", check(), 20)).toBe(10);
    expect(await trustedFloor(async () => held(), "pm1", check(), 20)).toBeUndefined();
  });

  // Bug caught: a failed read turned into "no floor", hiding the failure.
  it("lets a failed read throw", async () => {
    await expect(trustedFloor(async () => { throw new Error("party_members: down"); }, "pm1", check(), 10)).rejects.toThrow("down");
  });
});
