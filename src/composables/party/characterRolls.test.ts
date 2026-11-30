import { describe, expect, it } from "vitest";
import { IMPROVISED_ATTACK, spellAttackArgs, spellAttackArgsWithoutCaster, THROWN_ATTACK, UNARMED_ATTACK, weaponAttackFacts, type AttackFacts } from "./characterRolls";
import { testRolls } from "@/test/characterRolls";

const poisoned = { conditions: [{ name: "Poisoned" }] };

describe("spellAttackArgs", () => {
  it("adds the caster's bonus and states the attack as one made with a spell", () => {
    // Bug caught: a spell attack asked as a weapon attack, so a rule that waits on "with a spell" was offered, never applied.
    const feature = { feature: { id: "s", name: "Sharp Sight" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "attack", with: "spell" } }] } };
    const args = spellAttackArgs(testRolls({}, { features: [feature] as never }), 7, null, false);
    expect(args.modifier).toBe(7);
    expect(args.modes).toEqual(["advantage"]);
  });

  it("Innate Sorcery is one more advantage source, which Poisoned cancels, never decided early", () => {
    // 5e: advantage with disadvantage is straight. Bug caught: Innate Sorcery forced to advantage over a disadvantage.
    const args = spellAttackArgs(testRolls(poisoned), 7, "advantage", true);
    expect([...(args.modes as string[])].sort()).toEqual(["advantage", "advantage", "disadvantage"]);
  });

  it("states nothing for a caster without Innate Sorcery or a pick", () => {
    expect(spellAttackArgs(testRolls({}), 7, null, false).modes).toEqual([]);
  });
});

describe("attack facts", () => {
  const onlyRanged = { feature: { id: "r", name: "Sharpshooter" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "attack", delivery: "ranged" } }] } };
  const onlyUnarmed = { feature: { id: "u", name: "Brawler" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "attack", with: "unarmed" } }] } };
  const modeOf = (f: unknown, facts: AttackFacts) => testRolls({}, { features: [f] as never }).attack(facts).mode;

  it("a ranged weapon is a ranged attack and a melee one is not", () => {
    // Bug caught: every weapon attack stated as melee (or not stated), so a ranged-only effect never applied.
    expect(modeOf(onlyRanged, weaponAttackFacts(true))).toBe("advantage");
    expect(modeOf(onlyRanged, weaponAttackFacts(false))).toBe("normal");
  });

  it("a thrown weapon is a ranged weapon attack", () => {
    expect(modeOf(onlyRanged, THROWN_ATTACK)).toBe("advantage");
  });

  it("an unarmed strike is made with unarmed, and an improvised weapon is not", () => {
    // Bug caught: an unarmed strike rolled as a plain weapon attack.
    expect(modeOf(onlyUnarmed, UNARMED_ATTACK)).toBe("advantage");
    expect(modeOf(onlyUnarmed, IMPROVISED_ATTACK)).toBe("normal");
  });

  it("an attack of unknown shape is offered the effects that wait on it, never applied", () => {
    // Bug caught: an unknown custom attack stated as melee, silently applying or denying a delivery-bound effect.
    const answer = testRolls({}, { features: [onlyRanged] as never }).attack();
    expect(answer.mode).toBe("normal");
    expect(answer.offers).toHaveLength(1);
  });
});

describe("spellAttackArgsWithoutCaster", () => {
  it("keeps Innate Sorcery and the player's pick as undecided modes, with the bare bonus", () => {
    // Bug caught: a caster missing from the party list rolled with the pick dropped or Innate Sorcery forgotten.
    expect(spellAttackArgsWithoutCaster(7, "disadvantage", true)).toEqual({ modifier: 7, modes: ["advantage", "disadvantage"] });
    expect(spellAttackArgsWithoutCaster(7, null, false)).toEqual({ modifier: 7, modes: [] });
  });
});
