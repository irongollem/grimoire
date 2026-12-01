import { describe, expect, it } from "vitest";
import { calculateAc, type AcMember } from "@/rules/armorClass";
import { levelsSpentOf } from "@/rules/levelsSpent";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import { memberD20Extras } from "@/composables/encounters/runnerD20";

describe("levelsSpentOf", () => {
  // Bug caught: the browser handed the engine `member.level` (spent plus unspent) while the server handed `levels_spent`, so a hero
  // holding an unspent level had a different AC and d20 modifiers on the sheet and in the fight.
  it("is the level less the levels still unspent", () => {
    expect(levelsSpentOf({ level: 5, unspent_levels: 2 })).toBe(3);
    expect(levelsSpentOf({ level: 5, unspent_levels: 0 })).toBe(5);
  });

  it("reaches the engine's subject through the AC and the d20 extras", () => {
    const base = { id: "m", ruleset: "2014", proficiency_bonus: 2, class_choices: {}, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, level_choices: {}, rule_effects: [] } as const;
    const held = { ...base, level: 5, unspent_levels: 2 } as unknown as Parameters<typeof memberD20Extras>[0];
    expect(memberD20Extras(held, [], null, { worn: [], ready: true }).level).toBe(3);
    // The AC reads the same subject: a calculation over a held-level member equals one over a member of the levels spent.
    const acMember = (level: number, unspent_levels: number): AcMember => ({ ...base, level, unspent_levels });
    // A feature whose AC bonus is the character's level: the number shows which level the engine was given.
    const perLevel: EngineFeature = { feature: { id: "f", name: "Per level" }, mechanics: { passive: [{ kind: "ac_bonus", add: [{ kind: "level", of: "character" }] }] } };
    expect(calculateAc(acMember(5, 2), [], [perLevel], []).total).toBe(10 + 3);
  });
});
