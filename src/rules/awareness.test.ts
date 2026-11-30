import { describe, it, expect } from "vitest";
import { explainAwareness, formatAwarenessUse, readAwareness, type AwarenessSource } from "@/rules/awareness";
import { NO_JACK, ANY_CHECK } from "@/test/jackOfAllTrades";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";

// WIS 14 (+2), proficient at PB 3: Perception +5.
const base: AwarenessSource = {
  str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10,
  proficiency_bonus: 3,
  skill_proficiencies: { perception: "proficient" },
  conditions: [],
  ruleset: "2014",
};
const poisoned = { ...base, conditions: [{ name: "Poisoned" }] };

describe("readAwareness", () => {
  it("includes Jack of All Trades in an unproficient Perception bonus", () => {
    // PHB 2014 "Bard": d20 12, WIS +2, no Perception proficiency, half of PB 3 rounded down is 1.
    const unproficient = { ...base, skill_proficiencies: {} };
    expect(readAwareness(unproficient, { d20: 12, d20Second: 3 }, ANY_CHECK).total).toBe(15);
  });

  it("adds the Perception bonus to the first die when nothing imposes disadvantage, even if the second is higher", () => {
    // A bug reading max() or the second die would give 18 + 5.
    expect(readAwareness(base, { d20: 12, d20Second: 18 }, NO_JACK).total).toBe(12 + 5);
  });

  it("uses the bonus as the character stands now, so a level-up changes the total but not the die", () => {
    expect(readAwareness({ ...base, proficiency_bonus: 4 }, { d20: 12, d20Second: 3 }, NO_JACK).total).toBe(12 + 2 + 4);
  });

  it("takes the lower die while Poisoned (PHB 2014 / SRD 5.2 \"Poisoned\": disadvantage on ability checks)", () => {
    const reading = readAwareness(poisoned, { d20: 15, d20Second: 4 }, NO_JACK);
    expect(reading.die).toBe(4);
    expect(reading.total).toBe(4 + 5);
    expect(reading.mode).toBe("disadvantage");
    expect(reading.modeReasons).toEqual(["Poisoned"]);
  });

  it("Exhaustion 1 is disadvantage in 2014 and -2 in 2024, never both (PHB 2014 / SRD 5.2 \"Exhaustion\")", () => {
    const exhausted = [{ name: "Exhaustion", level: 1 }];
    const old = readAwareness({ ...base, conditions: exhausted, ruleset: "2014" }, { d20: 15, d20Second: 4 }, NO_JACK);
    const now = readAwareness({ ...base, conditions: exhausted, ruleset: "2024" }, { d20: 15, d20Second: 4 }, NO_JACK);
    expect([old.total, old.mode, old.modeReasons]).toEqual([4 + 5, "disadvantage", ["Exhaustion 1"]]);
    expect([now.total, now.mode, now.modeReasons, now.bonusReasons]).toEqual([15 + 5 - 2, "normal", [], ["Exhaustion 1 -2"]]);
  });

  it("2024 Exhaustion takes 2 per level (SRD 5.2: level 3 is -6)", () => {
    expect(readAwareness({ ...base, ruleset: "2024", conditions: [{ name: "Exhaustion", level: 3 }] }, { d20: 15, d20Second: 4 }, NO_JACK).total).toBe(15 + 5 - 6);
  });
});

describe("explainAwareness", () => {
  it("names both dice and the cause under disadvantage, so the DM sees why the number dropped", () => {
    const dice = { d20: 15, d20Second: 4 };
    expect(explainAwareness(dice, readAwareness(poisoned, dice, NO_JACK))).toBe("lower of 15 and 4 (disadvantage: Poisoned) + 5");
  });
});

/** A feature the character holds, with one effect. */
const held = (id: string, name: string, effect: PassiveEffect): EngineFeature[] => [{ feature: { id, name }, mechanics: { passive: [effect] } }];

describe("an advantage on the check", () => {
  const keen = held("k", "Keen Senses", { kind: "d20_mode", test: { roll: "check", skills: ["perception"] }, mode: "advantage" });
  // Bug: only disadvantage was read, so a feature's advantage on Perception kept the first die and lost the better of the two.
  it("keeps the higher of the two stored dice and says why", () => {
    const dice = { d20: 4, d20Second: 15 };
    const reading = readAwareness(base, dice, { features: keen, ruleset: "2014" });
    expect([reading.die, reading.total, reading.mode]).toEqual([15, 20, "advantage"]);
    expect(explainAwareness(dice, reading)).toBe("higher of 4 and 15 (advantage: Keen Senses) + 5");
  });
  it("advantage from a feature and Poisoned's disadvantage are a straight roll", () => {
    const reading = readAwareness(poisoned, { d20: 4, d20Second: 15 }, { features: keen, ruleset: "2014" });
    expect([reading.die, reading.mode]).toEqual([4, "normal"]);
  });
  // Bug: Jack of All Trades added twice (once in the bonus, once again as a condition-aware check), or a feature's bonus on a proficient skill ignored.
  it("counts a feature's bonus on a proficient check once", () => {
    const observant = held("o", "Observant", { kind: "d20_bonus", test: { roll: "check", skills: ["perception"] }, add: [{ kind: "flat", value: 2 }] });
    expect(readAwareness(base, { d20: 10, d20Second: 10 }, { features: observant, ruleset: "2014" }).total).toBe(10 + 5 + 2);
  });
});

describe("explainAwareness keeps a flat penalty out of the mode's reasons", () => {
  // Bug: a 2024 Exhaustion penalty was listed after "disadvantage:" beside Poisoned, as if it were a source of the disadvantage.
  it("Poisoned and 2024 Exhaustion: disadvantage from Poisoned only, the penalty beside the number", () => {
    const dice = { d20: 15, d20Second: 4 };
    const member = { ...poisoned, ruleset: "2024" as const, conditions: [{ name: "Poisoned" }, { name: "Exhaustion", level: 1 }] };
    expect(explainAwareness(dice, readAwareness(member, dice, NO_JACK))).toBe("lower of 15 and 4 (disadvantage: Poisoned) + 3 (Exhaustion 1 -2)");
  });
});

describe("formatAwarenessUse", () => {
  it("lists totals per character, leaving out characters whose roll was null (first rolls)", () => {
    const text = formatAwarenessUse([
      { name: "Mira", member: base, jack: NO_JACK, used: { d20: 10, d20Second: 2 } },
      { name: "Bram", member: base, jack: NO_JACK, used: null },
    ]);
    expect(text).toBe("Awareness used: Mira 15");
  });

  it("returns null when every use was a first roll, so no toast shows", () => {
    expect(formatAwarenessUse([{ name: "Bram", member: base, jack: NO_JACK, used: null }])).toBeNull();
  });

  it("flags nat 20 and nat 1 off the die that counts, not the total or the first die", () => {
    const text = formatAwarenessUse([
      { name: "A", member: base, jack: NO_JACK, used: { d20: 20, d20Second: 3 } },
      // The first die is a 20, but disadvantage makes the 1 count.
      { name: "B", member: poisoned, jack: NO_JACK, used: { d20: 20, d20Second: 1 } },
      // Total 20 but the die is 15: no flag.
      { name: "C", member: base, jack: NO_JACK, used: { d20: 15, d20Second: 20 } },
    ]);
    expect(text).toBe("Awareness used: A 25 (nat 20), B 6 (nat 1, disadvantage), C 20");
  });
});
