import { describe, expect, it } from "vitest";
import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";
import type { EngineFeature } from "../systems/dnd5e/engine/subject.types.ts";
import type { AppliedCondition } from "../types/condition.types.ts";
import { atTheirMaximum, characterHpMax, combatantHpMax, hpMaxTip, ownHpExtras, rosterHpMax, shownHp } from "./hpMax.ts";
import { scoreGear } from "../test/wornScoreGear.ts";

const feature = (id: string, name: string, ...passive: PassiveEffect[]): EngineFeature => ({ feature: { id, name }, mechanics: { passive } });
const toughness = feature("dwarven-toughness", "Dwarven Toughness", { kind: "hp_max", add: [{ kind: "level", of: "character", per: 1 }] });
const exhaustion = (level: number): AppliedCondition[] => [{ name: "Exhaustion", level }];
const member = { max_hp: 40 };

describe("characterHpMax", () => {
  // Bug: every reader printed the stored number, so Dwarven Toughness never raised the maximum.
  it("adds what a feature gives to the stored number", () => {
    expect(characterHpMax({ member, creature: { conditions: [], features: [toughness], level: 5 }, ruleset: "2014" }).max).toBe(45);
  });

  // Bug: halving before the adds gave 25, not the 22 the rule says (the whole maximum is halved).
  it("halves after the adds, rounding down, under 2014 Exhaustion 4", () => {
    const hp = characterHpMax({ member, creature: { conditions: exhaustion(4), features: [toughness], level: 5 }, ruleset: "2014" });
    expect(hp.max).toBe(22);
  });

  // Bug: tiers accumulate, so a creature at Exhaustion 5 kept its full maximum.
  it("keeps halving at the higher tiers, and not below 4", () => {
    expect(characterHpMax({ member, creature: { conditions: exhaustion(5) }, ruleset: "2014" }).max).toBe(20);
    expect(characterHpMax({ member, creature: { conditions: exhaustion(3) }, ruleset: "2014" }).max).toBe(40);
  });

  // Bug: the 2024 Exhaustion (a flat penalty on d20 Tests) halved hit points as the 2014 one does.
  it("does not halve under 2024 Exhaustion", () => {
    expect(characterHpMax({ member, creature: { conditions: exhaustion(4) }, ruleset: "2024" }).max).toBe(40);
  });

  // Bug: a one-point maximum halved to 0 and the character read as dead.
  it("is never below 1", () => {
    expect(characterHpMax({ member: { max_hp: 1 }, creature: { conditions: exhaustion(4) }, ruleset: "2014" }).max).toBe(1);
  });

  // Bug: a source named twice (a feature granted by class and by species) counted twice.
  it("counts one source once", () => {
    expect(characterHpMax({ member, creature: { conditions: [], features: [toughness, toughness], level: 5 }, ruleset: "2014" }).max).toBe(45);
  });
});

describe("rosterHpMax", () => {
  // Bug: a combatant seeded while the character was Exhausted carried the halving, and the fight applied it again.
  it("leaves conditions to the fight, whatever the caller hands it", () => {
    const creature = { features: [toughness], level: 5, conditions: exhaustion(4) } as never;
    expect(rosterHpMax({ member, creature, ruleset: "2014" })).toBe(45);
  });
});

describe("combatantHpMax", () => {
  // Bug: the seeded 45 got Dwarven Toughness again from the fight, giving 50.
  it("puts only the combatant's conditions on the number it was seeded with", () => {
    expect(combatantHpMax({ max_hp: 45, conditions: [] }, "2014")).toBe(45);
    expect(combatantHpMax({ max_hp: 45, conditions: exhaustion(4) }, "2014")).toBe(22);
  });
});

describe("shownHp and hpMaxTip", () => {
  // Bug: a halved maximum left "40 / 22" on the strip.
  it("never shows current hit points above the maximum", () => {
    expect(shownHp(40, 22)).toBe(22);
    expect(shownHp(10, 22)).toBe(10);
  });

  // Bug: a tooltip that went blank when the reasons ended left the old text behind.
  it("names the stored part and what moved it, and is never empty", () => {
    const hp = characterHpMax({ member, creature: { conditions: exhaustion(4), features: [toughness], level: 5 }, ruleset: "2014" });
    expect(hpMaxTip(hp)).toBe("22 (hit dice 40, Dwarven Toughness +5, Exhaustion 4 x0.5)");
    expect(hpMaxTip(characterHpMax({ member, creature: { conditions: [] }, ruleset: "2014" }))).toBe("40");
  });
});

describe("atTheirMaximum", () => {
  // Bug: a tactical reader judged who is hurt against the seeded 45 while Exhaustion 4 had left 22, and the fight's own state was never to be touched.
  it("gives readers the maximum with the combatant's own conditions and hp no higher, and leaves the rest as they were", () => {
    const tired = { hp: 40, max_hp: 45, conditions: exhaustion(4) };
    const well = { hp: 40, max_hp: 45, conditions: [] };
    const [a, b] = atTheirMaximum([tired, well], "2014");
    expect(a).toMatchObject({ hp: 22, max_hp: 22 });
    expect(b).toBe(well);
    expect(tired).toMatchObject({ hp: 40, max_hp: 45 });
  });
});

describe("ownHpExtras scores", () => {
  const sheet = { str: 10, dex: 10, con: 12, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, class_choices: {} };
  const extras = (attuned: boolean) => ownHpExtras({ member: sheet, levelsSpent: 5, features: [], gear: [scoreGear("Amulet of Health", "con", 19, attuned)], rules: [] });
  // Bug caught: the server's hit point maximum read the stored Constitution, so a feature that adds the Constitution modifier (Dwarven Toughness-like) ignored an Amulet of Health.
  it("an attuned Amulet of Health makes the Constitution the maximum reads 19", () => {
    expect(extras(true).abilityScores?.con).toBe(19);
    expect(extras(false).abilityScores?.con).toBe(12);
  });
  it("a feature that adds the Constitution modifier reads it", () => {
    const hardy = feature("hardy", "Hardy", { kind: "hp_max", add: [{ kind: "ability", ability: "con" }] });
    const maxWith = (attuned: boolean) => characterHpMax({ member, creature: { ...extras(attuned), features: [hardy], conditions: [] }, ruleset: "2014" }).max;
    // Con 12 to 19 is +3 a level over 5 levels (15), and the feature adds the new modifier (+4).
    expect(maxWith(true)).toBe(59);
    expect(maxWith(false)).toBe(41);
  });
});

describe("a raised Constitution moves the maximum (ownHpExtras)", () => {
  const sheet = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 3, class_choices: {} };
  const maxWith = (gear: ReturnType<typeof scoreGear>[]) => characterHpMax({ member: { max_hp: 40 }, creature: { ...ownHpExtras({ member: sheet, levelsSpent: 5, features: [], gear, rules: [] }), conditions: [] }, ruleset: "2014" }).max;
  // Bug caught: the stored maximum was built from Con 10, so an Amulet of Health (Con 19, +4) added nothing to it.
  it("adds the modifier gained once per level while the amulet is attuned", () => {
    expect(maxWith([scoreGear("Amulet of Health", "con", 19, true)])).toBe(60);
  });
  // Bug caught: an amulet not attuned still raised the maximum.
  it("adds nothing unattuned or without gear", () => {
    expect(maxWith([scoreGear("Amulet of Health", "con", 19, false)])).toBe(40);
    expect(maxWith([])).toBe(40);
  });
});
