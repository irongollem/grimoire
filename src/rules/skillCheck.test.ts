import { describe, it, expect } from "vitest";
import {
  checkAnswer,
  jackOfAllTrades,
  type JackOfAllTrades,
  skillCheckAnswer,
  passiveScore,
  skillCheckBonus,
  statBlockPassive,
  statBlockSkillBonus,
  type SkillCheckSource,
} from "@/rules/skillCheck";
import { ANY_CHECK, NO_JACK, SKILL_CHECK } from "@/test/jackOfAllTrades";
import type { SkillKey } from "@/types/party.types";
import type { Sourced } from "@/systems/dnd5e/engine/effects.types";

const TENS = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

function source(over: Partial<SkillCheckSource> = {}): SkillCheckSource {
  return {
    str: 10,
    dex: 16, // +3
    con: 12,
    int: 8,
    wis: 14,
    cha: 10,
    proficiency_bonus: 3,
    skill_proficiencies: {},
    ...over,
  };
}

/** What the engine adds to an unproficient check at all tens with a +4 proficiency bonus: a plain one, or the skill named. */
function gain(jack: JackOfAllTrades, skill?: SkillKey): number {
  return checkAnswer({ source: source({ ...TENS, proficiency_bonus: 4, skill_proficiencies: {} }), jack, ability: "str", skill }).bonus;
}

describe("skillCheckBonus", () => {
  // PHB 2014 "Skill proficiency" / "Expertise": proficiency bonus, doubled by expertise.
  it("returns the raw ability modifier when not proficient", () => {
    // Stealth keys off DEX (16 → +3), no proficiency.
    expect(skillCheckBonus(source(), "stealth", NO_JACK.ruleset, NO_JACK)).toBe(3);
  });

  it("adds the proficiency bonus when proficient", () => {
    expect(skillCheckBonus(source({ skill_proficiencies: { stealth: "proficient" } }), "stealth", NO_JACK.ruleset, NO_JACK)).toBe(6);
  });

  it("doubles the proficiency bonus for expertise", () => {
    expect(skillCheckBonus(source({ skill_proficiencies: { stealth: "expertise" } }), "stealth", NO_JACK.ruleset, NO_JACK)).toBe(9);
  });

  it("keys off the skill's own ability (Athletics → STR)", () => {
    // STR 10 → +0, proficient (+3).
    expect(skillCheckBonus(source({ skill_proficiencies: { athletics: "proficient" } }), "athletics", NO_JACK.ruleset, NO_JACK)).toBe(3);
  });

  it("uses override scores while keeping the member's proficiency", () => {
    // Beast DEX 20 → +5, plus proficiency +3.
    const s = source({ skill_proficiencies: { stealth: "proficient" } });
    const beast = { str: 12, dex: 20, con: 14, int: 3, wis: 12, cha: 6 };
    expect(skillCheckBonus(s, "stealth", "2014", { abilityScores: beast })).toBe(8);
  });

  it("treats a missing proficiency map as no proficiency", () => {
    expect(skillCheckBonus(source({ skill_proficiencies: null }), "stealth", NO_JACK.ruleset, NO_JACK)).toBe(3);
  });
});

describe("passiveScore", () => {
  // PHB 2014 "Passive Checks": 10 + all modifiers that normally apply to the check.
  it("is 10 plus the check bonus", () => {
    // WIS 14 → +2, proficient (+3).
    expect(passiveScore(source({ skill_proficiencies: { perception: "proficient" } }), "perception", "2014", { conditions: [] })).toBe(15);
  });

  it("takes Jack of All Trades, so a 2014 Bard 2 unproficient in Perception sees 10 + 2 + 1", () => {
    // PHB 2014 "Passive Checks": every modifier that applies to the check applies; WIS +2, half of PB 3 is 1.
    expect(passiveScore(source(), "perception", "2014", { conditions: [], features: ANY_CHECK.features })).toBe(13);
  });

  it("honours override scores", () => {
    const beast = { str: 12, dex: 12, con: 12, int: 3, wis: 6, cha: 6 }; // WIS 6 → -2
    expect(passiveScore(source(), "perception", "2014", { conditions: [], abilityScores: beast })).toBe(8);
  });

  // #1439: a custom rule's +N to Perception counted on the active roll and not on the passive score.
  it("adds what a custom rule and a worn item give a Perception check, and nothing for another skill", () => {
    const bonus = (id: string, value: number): Sourced => ({
      effect: { kind: "d20_bonus", test: { roll: "check", skills: ["perception"] }, add: [{ kind: "flat", value }] },
      source: { kind: "rule", id, label: id },
    });
    const creature = { conditions: [], rules: [bonus("keen-eyed", 3)], items: [bonus("lantern", 1)] };
    // WIS +2, rule +3, item +1.
    expect(passiveScore(source(), "perception", "2014", creature)).toBe(16);
    expect(passiveScore(source(), "insight", "2014", creature)).toBe(12);
  });

  // PHB 2014 "Passive Checks": +5 with advantage on the check, -5 with disadvantage. WIS +2, so 12 flat.
  it("takes 5 off for disadvantage, adds 5 for advantage, and neither when both apply", () => {
    const poisoned = [{ name: "Poisoned" }];
    const keen: Sourced = { effect: { kind: "d20_mode", test: { roll: "check", skills: ["perception"] }, mode: "advantage" }, source: { kind: "rule", id: "k", label: "Keen" } };
    expect(passiveScore(source(), "perception", "2014", { conditions: poisoned })).toBe(7);
    expect(passiveScore(source(), "perception", "2014", { conditions: [], rules: [keen] })).toBe(17);
    expect(passiveScore(source(), "perception", "2014", { conditions: poisoned, rules: [keen] })).toBe(12);
  });
});

describe("Jack of All Trades on a check", () => {
  // PHB 2014 "Bard": half the proficiency bonus, rounded down, on a check that does not already include it.
  it("adds half the proficiency bonus to an unproficient skill", () => {
    // DEX +3, half of PB 4 is 2.
    expect(skillCheckBonus(source({ proficiency_bonus: 4 }), "stealth", ANY_CHECK.ruleset, ANY_CHECK)).toBe(5);
  });

  it("rounds an odd proficiency bonus down", () => {
    // DEX +3, half of PB 3 is 1.5, rounded down to 1.
    expect(skillCheckBonus(source(), "stealth", ANY_CHECK.ruleset, ANY_CHECK)).toBe(4);
  });

  it("adds nothing to a proficient skill", () => {
    expect(skillCheckBonus(source({ skill_proficiencies: { stealth: "proficient" } }), "stealth", ANY_CHECK.ruleset, ANY_CHECK)).toBe(6);
  });

  it("adds nothing to an expertise skill", () => {
    expect(skillCheckBonus(source({ skill_proficiencies: { stealth: "expertise" } }), "stealth", ANY_CHECK.ruleset, ANY_CHECK)).toBe(9);
  });

  it("applies to a 2024 skill check the character lacks proficiency in", () => {
    // SRD 5.2 "Bard": Strength (Athletics) without Athletics proficiency gets the half.
    expect(skillCheckBonus(source({ proficiency_bonus: 4 }), "athletics", SKILL_CHECK.ruleset, SKILL_CHECK)).toBe(2);
  });

  // Bug: ignoring `skill_only` in matching gave a 2024 Bard half proficiency on a plain Strength check (and initiative).
  it("a 2024 Bard gets nothing on a plain ability check and the half on an unproficient skill; a 2014 Bard gets both", () => {
    // PHB 2014: "any ability check"; SRD 5.2: only a check that uses a skill.
    expect(gain(SKILL_CHECK)).toBe(0);
    expect(gain(SKILL_CHECK, "athletics")).toBe(2);
    expect(gain(ANY_CHECK)).toBe(2);
    expect(gain(ANY_CHECK, "athletics")).toBe(2);
  });

  it("adds nothing for a character without the feature", () => {
    expect(gain(NO_JACK, "athletics")).toBe(0);
  });
});

describe("statBlockPassive", () => {
  const block = { str: 3, dex: 15, con: 10, int: 3, wis: 12, cha: 7 };

  // Bug: a pet with Perception +3 shows passive 11 (its Wisdom alone), so a
  // DM checks the party's watch against the wrong number.
  it("uses the bonus the stat block lists for the skill", () => {
    expect(statBlockPassive({ ...block, skills: { perception: "+3" } }, "perception")).toBe(13);
  });

  // Bug: an imported block keys its skills as printed ("Perception"), and the
  // listed bonus is missed.
  it("matches a skill keyed as printed", () => {
    expect(statBlockPassive({ ...block, skills: { Perception: "+5" } }, "perception")).toBe(15);
  });

  // Bug: an unlisted skill scores 10, or NaN, instead of 10 + the ability modifier.
  it("falls back to the ability modifier for a skill the block does not list", () => {
    expect(statBlockPassive({ ...block, skills: { perception: "+3" } }, "investigation")).toBe(6);
    expect(statBlockPassive(block, "insight")).toBe(11);
  });
});

describe("statBlockSkillBonus", () => {
  const block = { str: 3, dex: 15, con: 10, int: 3, wis: 12, cha: 7 };

  // Bug: a Stealth roll for a monster ignores its listed +6 and rolls with Dex alone, so a master of stealth hides like anyone else.
  // Dex 15 is +2, the listed skill is +6: the check adds 6, not 2.
  it("adds the listed bonus, and the ability modifier when the skill is not listed", () => {
    expect(statBlockSkillBonus({ ...block, skills: { stealth: "+6" } }, "stealth")).toBe(6);
    expect(statBlockSkillBonus(block, "stealth")).toBe(2);
    // Wis 12 is +1.
    expect(statBlockSkillBonus(block, "perception")).toBe(1);
  });
});

describe("skillCheckAnswer: the whole check, conditions and features together", () => {
  const reliable = jackOfAllTrades([{ feature: { id: "rt", name: "Reliable Talent" }, mechanics: { passive: [{ kind: "d20_floor", test: { roll: "check", skills: ["stealth"] }, min_die: 10 }] } }], "2014");
  const mark = jackOfAllTrades([{ feature: { id: "sm", name: "Shadow Mark" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "check", skills: ["stealth"] }, add: [{ kind: "flat", value: 2 }] }] } }], "2014");

  // Bug: Jack of All Trades added by the caller AND by the resolver, or not at all once conditions entered the same call.
  it("counts Jack of All Trades once on an unproficient check, and says the check is not proficient", () => {
    const answer = skillCheckAnswer(source(), "stealth", ANY_CHECK);
    expect(answer).toMatchObject({ proficient: false, base: 3, bonus: 1, modifier: 4 });
  });

  // Bug: a feature's bonus counted only on checks without proficiency, so Expertise-adjacent features did nothing.
  it("counts a feature's bonus on a proficient check, which the static bonus counts too", () => {
    const proficient = source({ skill_proficiencies: { stealth: "proficient" } });
    expect(skillCheckAnswer(proficient, "stealth", mark)).toMatchObject({ proficient: true, base: 6, bonus: 2, modifier: 8 });
    expect(skillCheckBonus(proficient, "stealth", mark.ruleset, mark)).toBe(8);
    expect(skillCheckBonus(source(), "stealth", mark.ruleset, mark)).toBe(5);
  });

  // Bug: the static number (a sheet, a passive score) included a passing condition, so a poisoned character's sheet changed.
  it("a static bonus never reads conditions, a rolled answer does", () => {
    const tired = [{ name: "Exhaustion", level: 2 }];
    expect(skillCheckBonus(source(), "stealth", "2024", {})).toBe(3);
    expect(skillCheckAnswer(source(), "stealth", { features: [], ruleset: "2024" }, { conditions: tired })).toMatchObject({ bonus: -4, modifier: -1 });
  });

  it("gives the mode of the character's conditions and says why", () => {
    const answer = skillCheckAnswer(source(), "stealth", NO_JACK, { conditions: [{ name: "Poisoned" }] });
    expect(answer?.mode).toBe("disadvantage");
    expect(answer?.reasons.map((r) => r.source.label)).toEqual(["Poisoned"]);
  });

  it("carries a floor on the natural roll for the caller to raise the die with", () => {
    expect(skillCheckAnswer(source({ skill_proficiencies: { stealth: "proficient" } }), "stealth", reliable)?.floor).toBe(10);
    expect(skillCheckAnswer(source({ skill_proficiencies: { stealth: "proficient" } }), "perception", reliable)?.floor).toBeNull();
  });

  it("is null for a key that is no skill, and a plain ability check is never proficient", () => {
    expect(skillCheckAnswer(source(), "nonsense" as never, NO_JACK)).toBeNull();
    expect(checkAnswer({ source: source({ skill_proficiencies: { athletics: "expertise" } }), jack: ANY_CHECK, ability: "str" })).toMatchObject({ proficient: false, base: 0, modifier: 1 });
  });

  it("the beast's scores replace the character's while the proficiency stays", () => {
    const beast = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
    expect(skillCheckAnswer(source({ skill_proficiencies: { stealth: "proficient" } }), "stealth", NO_JACK, { overrideScores: beast })?.modifier).toBe(3);
  });
});

describe("an ability amount on a check bonus reads the real score", () => {
  const stalker = jackOfAllTrades([{ feature: { id: "s", name: "Sage" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "check" }, add: [{ kind: "ability", ability: "wis" }] }] } }], "2014");
  // Bug caught: the amount read a neutral 10, so a feature adding the Wisdom modifier to checks added nothing.
  it("checkAnswer and skillCheckBonus use the character's Wisdom (14 is +2), and a beast's scores where given", () => {
    expect(checkAnswer({ source: source(), jack: stalker, ability: "str" }).bonus).toBe(2);
    expect(skillCheckBonus(source(), "stealth", stalker.ruleset, stalker)).toBe(3 + 2);
    expect(skillCheckBonus(source(), "stealth", "2014", { features: stalker.features, abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 18, cha: 10 } })).toBe(0 + 4);
  });
  it("checkAnswer judges an effect that scales by the scores it is given", () => {
    const plain = (wis: number) => checkAnswer({ source: source({ proficiency_bonus: 3 }), jack: stalker, ability: "str", overrideScores: { str: 10, dex: 10, con: 10, int: 10, wis, cha: 10 } }).bonus;
    expect(plain(18)).toBe(4);
    expect(plain(8)).toBe(-1);
  });
});
