import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import { describe, expect, it } from "vitest";
import { checkBonus, type CheckBonusInput } from "./checkBonus";
import type { RollAsk } from "./soloTypes";
import type { AppliedCondition } from "@/types/condition.types";
import { NO_JACK, ANY_CHECK, SKILL_CHECK } from "@/test/jackOfAllTrades";

const scores = { str: 10, dex: 14, con: 12, int: 10, wis: 16, cha: 8 };
const cond = (name: string, extra: Record<string, unknown> = {}) => ({ name, ...extra }) as unknown as AppliedCondition;

function input(over: Partial<CheckBonusInput["member"]> = {}, rest: Partial<CheckBonusInput> = {}): CheckBonusInput {
  return {
    member: { ...scores, proficiency_bonus: 3, skill_proficiencies: {}, saving_throw_proficiencies: [], conditions: [], class_choices: {}, rule_effects: [], ...over },
    scores,
    jack: NO_JACK,
    level: 1,
    ruleset: "2014",
    gear: {},
    ...rest,
  };
}
/** What a worn, attuned Ring of Protection hands a d20 (`d20GearOf`): +1 on a save, nothing on a check. */
const RING: CheckBonusInput["gear"] = {
  items: [{ effect: { kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }] }, source: { kind: "item", id: "ring#0", label: "Ring of Protection" } }],
};
const skill = (key: RollAsk["skill"], ability: RollAsk["ability"] = "wis"): RollAsk => ({ label: "x", kind: "check", ability, skill: key });
const save = (ability: RollAsk["ability"]): RollAsk => ({ label: "x", kind: "save", ability, skill: null });
const plain = (ability: RollAsk["ability"]): RollAsk => ({ label: "x", kind: "check", ability, skill: null });

describe("checkBonus", () => {
  // PHB 2014 "Proficiency Bonus" / "Expertise": proficiency adds the bonus once, expertise twice. WIS 16 is +3, PB +3.
  // Bug caught: expertise scored as plain proficiency, or an unproficient skill scored with proficiency.
  it("doubles proficiency for expertise, adds it once for proficient and not at all otherwise", () => {
    const at = (level: "none" | "proficient" | "expertise") => checkBonus(skill("perception"), input({ skill_proficiencies: { perception: level } })).bonus;
    expect(at("none")).toBe(3);
    expect(at("proficient")).toBe(6);
    expect(at("expertise")).toBe(9);
  });

  // PHB 2014 "Saving Throws": a proficient save adds the proficiency bonus. DEX 14 is +2.
  // Bug caught: every save getting proficiency, or none.
  it("adds proficiency to a proficient save and not to an unproficient one", () => {
    expect(checkBonus(save("dex"), input({ saving_throw_proficiencies: ["dex"] })).bonus).toBe(5);
    expect(checkBonus(save("dex"), input()).bonus).toBe(2);
    expect(checkBonus(save("dex"), input({}, { gear: RING })).bonus).toBe(3);
    expect(checkBonus(skill("perception"), input({}, { gear: RING })).bonus).toBe(checkBonus(skill("perception"), input()).bonus);
    expect(checkBonus(save("dex"), input({ saving_throw_proficiencies: ["wis"] })).bonus).toBe(2);
  });

  // DMG 2014 ch. 7 "Ring of Protection": +1 to saves while worn and attuned. It counts once: the engine's answer holds it and
  // the entry does not. Bug caught: the card showing a save one short of what the sheet rolls, or the ring added twice.
  it("counts a worn Ring of Protection once on a save and leaves a check alone", () => {
    expect(checkBonus(save("wis"), input({ saving_throw_proficiencies: ["wis"] }, { gear: RING })).bonus).toBe(7);
  });

  // Bug caught: a feature that asks for heavy armour judged on an empty wardrobe, so a skill check never saw it.
  it("judges a feature's armour condition on a check by what is worn", () => {
    const wearing = { armor: "heavy" as const, wornArmor: null, shield: null };
    const feature = { feature: { id: "f", name: "Plated" }, mechanics: { passive: [{ kind: "d20_bonus" as const, test: { roll: "check" as const }, add: [{ kind: "flat" as const, value: 2 }], when: { armor: "heavy" as const } }] } };
    const jack = { features: [feature] as never };
    const bare = checkBonus(skill("stealth", "dex"), input({}, { jack: { ...input().jack, ...jack } })).bonus;
    expect(checkBonus(skill("stealth", "dex"), input({}, { jack: { ...input().jack, ...jack }, gear: { wearing } })).bonus).toBe(bare + 2);
  });

  // PHB 2014 "Chain Mail": Stealth disadvantage. Bug caught: the table's skill check built from the member alone, blind to the gear.
  it("hands a Stealth check the disadvantage worn armour gives", () => {
    const noisy: CheckBonusInput["gear"] = {
      items: [{ effect: { kind: "d20_mode", test: { roll: "check", skills: ["stealth"] }, mode: "disadvantage" }, source: { kind: "item", id: "cm#0", label: "Chain Mail" } }],
    };
    expect(checkBonus(skill("stealth", "dex"), input({}, { gear: noisy })).modes).toEqual(["disadvantage"]);
    expect(checkBonus(skill("perception"), input({}, { gear: noisy })).modes).toEqual([]);
  });

  // PHB 2014 "Bard: Jack of All Trades": half proficiency, rounded down (1), on a check without proficiency.
  // Bug caught: Jack applied to a save, or to a skill the character is proficient in.
  it("gives Jack of All Trades a plain ability check and an unproficient skill, never a save or a proficient skill", () => {
    const jack = { jack: ANY_CHECK } as const;
    expect(checkBonus(plain("dex"), input({}, jack)).bonus).toBe(3);
    expect(checkBonus(skill("perception"), input({}, jack)).bonus).toBe(4);
    expect(checkBonus(skill("perception"), input({ skill_proficiencies: { perception: "proficient" } }, jack)).bonus).toBe(6);
    expect(checkBonus(save("dex"), input({}, jack)).bonus).toBe(2);
  });

  // SRD 5.2 "Bard: Jack of All Trades": only a check that uses a skill proficiency you lack, so no plain ability check.
  it("leaves a plain ability check without Jack of All Trades under the 2024 wording", () => {
    expect(checkBonus(plain("dex"), input({}, { jack: SKILL_CHECK })).bonus).toBe(2);
  });

  // PHB 2014 "Variant: Skills with Different Abilities": Strength (Intimidation) uses the Strength modifier.
  // Bug caught: the table's asked ability ignored, scoring Charisma (8, -1) instead of Strength (10, 0).
  it("uses the asked ability for a skill with another ability than its own", () => {
    expect(checkBonus(skill("intimidation", "str"), input({ skill_proficiencies: { intimidation: "proficient" } })).bonus).toBe(3);
  });

  // SRD 5.1 "Conditions" (Poisoned): disadvantage on ability checks. Restrained: disadvantage on DEX saves only.
  // Bug caught: a condition's disadvantage dropped, or applied to the wrong kind of roll, or left without its reason.
  it("lists a condition's disadvantage as a source, with its reason, on the right roll only", () => {
    const poisoned = checkBonus(skill("perception"), input({ conditions: [cond("Poisoned")] }));
    expect(poisoned.modes).toEqual(["disadvantage"]);
    expect(poisoned.reasons).toEqual(["Disadvantage: Poisoned"]);
    expect(checkBonus(save("wis"), input({ conditions: [cond("Poisoned")] })).modes).toEqual([]);
    expect(checkBonus(save("dex"), input({ conditions: [cond("Restrained")] })).modes).toEqual(["disadvantage"]);
    expect(checkBonus(save("wis"), input({ conditions: [cond("Restrained")] })).modes).toEqual([]);
    expect(checkBonus(plain("wis"), input())).toMatchObject({ modes: [], reasons: [], offers: [], dice: [], floor: null });
  });

  // #911 wave 4: a feature's advantage is a source like a condition's, and both stay undecided for the card.
  // Bug caught: the feature's advantage ignored, or folded into a mode already decided so a later pick could not cancel it.
  it("hands over a feature's advantage beside a condition's disadvantage, both undecided", () => {
    const keen = { feature: { id: "keen", name: "Keen Mind" }, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "check", skills: ["perception"] }, mode: "advantage" }] as PassiveEffect[] } };
    const got = checkBonus(skill("perception"), input({ conditions: [cond("Poisoned")] }, { jack: { features: [keen], ruleset: "2014" } }));
    expect([...got.modes].sort()).toEqual(["advantage", "disadvantage"]);
    expect(got.reasons).toEqual(expect.arrayContaining(["Advantage: Keen Mind", "Disadvantage: Poisoned"]));
  });

  // Bug caught: Bless-like dice dropped from the card, or counted in the flat bonus.
  it("lists a feature's bonus dice apart from the flat bonus, with the source named", () => {
    const blessed = { feature: { id: "b", name: "Blessing" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "any" }, add: [], dice: "1d4" }] as PassiveEffect[] } };
    const got = checkBonus(skill("perception"), input({}, { jack: { features: [blessed], ruleset: "2014" } }));
    expect(got.dice).toEqual(["1d4"]);
    expect(got.bonus).toBe(3);
    expect(got.reasons).toContain("Blessing +1d4");
  });

  // Reliable Talent: the server totals max(kept, floor) + bonus, so the floor is handed over and named as a reason.
  // Bug caught: the floor dropped on the way to the card, so a proficient rogue rolls a plain die.
  it("hands over a floor and names its source", () => {
    const reliable = { feature: { id: "r", name: "Reliable Talent" }, mechanics: { passive: [{ kind: "d20_floor", test: { roll: "check" }, min_die: 10 }] as PassiveEffect[] } };
    const got = checkBonus(skill("perception"), input({}, { jack: { features: [reliable], ruleset: "2014" } }));
    expect(got.floor).toBe(10);
    expect(got.reasons).toEqual(["Reliable Talent (natural 10 at least)"]);
    expect(got.bonus).toBe(3);
  });

  // #911: an effect that scales with level reads the character's level. Level 6 adds 6.
  // Bug caught: the level not handed to the engine, so a level-scaled bonus adds nothing (the engine's neutral level 1).
  it("scales an effect with the character's level", () => {
    const grows = { feature: { id: "g", name: "Growing Lore" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "check" }, add: [{ kind: "level", of: "character" }] }] as PassiveEffect[] } };
    const at = (level: number) => checkBonus(plain("wis"), input({}, { level, jack: { features: [grows], ruleset: "2014" } })).bonus;
    expect(at(6)).toBe(3 + 6);
    expect(at(2)).toBe(3 + 2);
    // Bug caught: the level handed to the check but not to the save, so the same effect adds nothing there.
    const guards = { feature: { id: "s", name: "Warded Mind" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "level", of: "character" }] }] as PassiveEffect[] } };
    expect(checkBonus(save("wis"), input({}, { level: 4, jack: { features: [guards], ruleset: "2014" } })).bonus).toBe(3 + 4);
  });

  // "Apply when known, offer otherwise": a save asked without what it resists offers the effect that waits on it.
  // Bug caught: the effect applied unasked (advantage the situation never earned) or silently lost.
  it("offers an effect that waits on a fact the table did not state, and applies nothing for it", () => {
    const brave = { feature: { id: "brave", name: "Brave" }, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "save", against: ["frightened"] }, mode: "advantage" }] as PassiveEffect[] } };
    const got = checkBonus(save("wis"), input({}, { jack: { features: [brave], ruleset: "2014" } }));
    expect(got.modes).toEqual([]);
    expect(got.offers).toHaveLength(1);
    expect(got.offers[0]).toMatchObject({ mode: "advantage" });
    expect(got.offers[0].label).toContain("Brave");
  });

  // SRD 5.2 Bard + "Exhaustion": a 2024 bard at exhaustion 2 with PB 3 and WIS +3 on an unproficient skill is 3 + 1 - 4.
  // Bug caught: Jack of All Trades or the Exhaustion penalty added a second time (once by the engine, once by the card).
  it("counts Jack of All Trades and 2024 exhaustion once each", () => {
    const got = checkBonus(skill("perception"), input({ conditions: [cond("Exhaustion", { level: 2 })] }, { jack: SKILL_CHECK, ruleset: "2024" }));
    expect(got.bonus).toBe(0);
  });

  // SRD 5.2 "Exhaustion": every d20 Test is reduced by 2 x level. Level 2 is -4.
  // Bug caught: the 2024 penalty left off a skill, a plain check or a save, which the sheet applies to all three.
  it("subtracts 2024 exhaustion from a skill check, a plain check and a save", () => {
    const tired = { conditions: [cond("Exhaustion", { level: 2 })] };
    const table = input(tired, { ruleset: "2024" });
    expect(checkBonus(skill("perception"), table).bonus).toBe(3 - 4);
    expect(checkBonus(plain("wis"), table).bonus).toBe(3 - 4);
    expect(checkBonus(save("wis"), table).bonus).toBe(3 - 4);
  });

  // A Wild Shape form's STR, DEX and CON replace the character's own (PHB 2014 "Wild Shape").
  it("scores from the scores in effect, not the character's own", () => {
    expect(checkBonus(save("str"), input({}, { scores: { ...scores, str: 18 } })).bonus).toBe(4);
  });
});

describe("a toggled feature on a save", () => {
  const drawIn = [{ feature: { id: "di", name: "Draw In" }, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "save", abilities: ["str", "con"] }, mode: "advantage", when: { toggle: "draw_in" } }] } }];
  const jack = { ...NO_JACK, features: drawIn } as never;
  // Bug caught: the character's switched-on toggles never reaching the save's creature, so a feature that waits on one never applied.
  it("gives advantage only while the toggle is switched on", () => {
    expect(checkBonus(save("con"), input({ class_choices: { draw_in_active: true } }, { jack })).modes).toEqual(["advantage"]);
    expect(checkBonus(save("con"), input({}, { jack })).modes).toEqual([]);
  });
});

describe("a toggled feature on a check", () => {
  const keen = [{ feature: { id: "k", name: "Keen" }, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "check", abilities: ["wis"] }, mode: "advantage", when: { toggle: "keen" } }] } }];
  const jack = { ...NO_JACK, features: keen } as never;
  // Bug caught: the toggle reaching a save but not a check, so a feature's advantage on checks never applied.
  it("gives advantage only while the toggle is switched on", () => {
    expect(checkBonus(plain("wis"), input({ class_choices: { keen_active: true } }, { jack })).modes).toEqual(["advantage"]);
    expect(checkBonus(plain("wis"), input({}, { jack })).modes).toEqual([]);
  });
});

describe("a custom rule of the table (#911 wave 7)", () => {
  const rule = (roll: "check" | "save") => [{ rule_id: "r1", label: "Cold: Frozen", value: 2, effects: [{ kind: "d20_mode", mode: "disadvantage", test: { roll } }] }];

  // Bug caught: a check the AI table asked for ignored the rules of the table.
  it("acts on a check", () => {
    expect(checkBonus({ kind: "check", ability: "str", skill: null } as unknown as RollAsk, input({ rule_effects: rule("check") })).modes).toEqual(["disadvantage"]);
  });

  // Bug caught: the card's save was judged by a creature built without the rules, though its check was not.
  it("acts on a save", () => {
    expect(checkBonus({ kind: "save", ability: "con" } as unknown as RollAsk, input({ rule_effects: rule("save") })).modes).toEqual(["disadvantage"]);
  });

  // Bug caught: a DM's next-roll ruling read off the member but never handed to the card (`cardFromAnswer` dropped it), so it was never claimed or shown.
  it("hands the card a DM's ruling for the next roll to claim, not applied to the modes", () => {
    const row = { rule_id: "r1", source: "dm", label: null, reason: "high ground", value: null, once_for: "m1", effects: [{ kind: "d20_mode", test: { roll: "check" }, mode: "advantage" }] };
    const card = checkBonus(skill("perception"), input({ rule_effects: [row] as never }));
    expect(card.modes).toEqual([]);
    expect(card.oneShots).toMatchObject([{ mode: "advantage", claim: { member: "m1", effect: "r1" } }]);
  });

  // PHB 2014 "Death Saving Throws": a saving throw with no ability. Bug caught: the death save judged as a plain d20 (a ruling, a save feature or a condition's save disadvantage never applied), or a ruling worded for "any roll" missed.
  it("judges a death save as a saving throw: a save ruling, a death-save ruling and an any-roll ruling reach the card, a plain check ruling does not", () => {
    const row = (id: string, roll: string) => ({ rule_id: id, source: "dm", label: null, reason: null, value: null, once_for: "m1", effects: [{ kind: "d20_mode", test: { roll }, mode: "advantage" }] });
    const card = checkBonus("death_save", input({ rule_effects: [row("a", "save"), row("b", "any"), row("c", "check"), row("d", "death_save")] as never }));
    expect(card.oneShots.map((o) => o.claim.effect).sort()).toEqual(["a", "b", "d"]);
    expect(card.bonus).toBe(0);
  });
});
