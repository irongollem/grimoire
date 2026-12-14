import { describe, expect, it } from "vitest";
import { saveRollMode } from "@/rules/combat/savingThrow";
import type { WornGear } from "@/rules/armorClass";
import type { Item } from "@/types/item.types";
import { characterHpMax } from "@/rules/hpMax";
import { scoreGear } from "@/test/wornScoreGear";
import type { Monster } from "@/types/monster.types";
import { abilityCheckAsk, abilityKeyOf, attackAsk, composeD20, memberD20Extras, modeLine, statBlockSkillAsk, wornForm } from "./runnerD20";

const member = { class_choices: {}, rule_effects: [], level: 5, unspent_levels: 0, proficiency_bonus: 3, str: 8, dex: 14, con: 12, int: 10, wis: 10, cha: 10 };
const NO_GEAR = { worn: [], ready: true };
const bear = { id: "bear", stat_block: { str: 19, dex: 10, con: 14 } } as unknown as Monster;

describe("wornForm and memberD20Extras", () => {
  // Bug caught: a wild-shaped druid's roll scaling with the druid's own STR instead of the beast's.
  it("takes the worn beast's STR, DEX and CON and keeps the character's other scores", () => {
    const form = wornForm({ wildshape: { monster_id: "bear" } as never }, [bear]);
    expect(memberD20Extras(member, [], form, NO_GEAR).abilityScores).toEqual({ str: 19, dex: 10, con: 14, int: 10, wis: 10, cha: 10 });
  });

  it("keeps the character's own scores when no form is worn or its stat block is missing", () => {
    expect(wornForm({ wildshape: undefined }, [bear])).toBeNull();
    expect(wornForm({ wildshape: { monster_id: "gone" } as never }, [bear])).toBeNull();
    expect(memberD20Extras(member, [], null, NO_GEAR).abilityScores).toMatchObject({ str: 8, dex: 14 });
  });
});

describe("memberD20Extras and a DM's ruling for the next roll (#1437 t11)", () => {
  const ruling = { rule_id: "e1", label: "DM's ruling", value: null, effects: [{ kind: "d20_mode", mode: "advantage", test: { roll: "any" } }], source: "dm" as const, reason: "High ground", once_for: "m1" };
  const withRuling = { ...member, rule_effects: [ruling] } as typeof member;
  const ask = abilityCheckAsk("Check", "str", 0);

  // Bug caught: a ruling reaching a number that is only shown (or a fight the server resolves), where nothing would ever claim it.
  it("counts only for a roll that asks for it", () => {
    expect(memberD20Extras(withRuling, [], null, NO_GEAR).rules).toEqual([]);
    expect(memberD20Extras(withRuling, [], null, NO_GEAR, { nextRoll: true }).rules).toHaveLength(1);
  });

  // Bug caught: the runner's PC roll applying the ruling without handing the prompt its claim, so it never ran out.
  it("reaches the prompt as a one-shot to claim, not as a standing mode", () => {
    const creature = { ...memberD20Extras(withRuling, [], null, NO_GEAR, { nextRoll: true }), conditions: [] };
    const { prompt } = composeD20({ ask, creature, ruleset: "2014", dmMode: "normal" });
    expect(prompt.oneShots.map((o) => o.claim)).toEqual([{ member: "m1", effect: "e1" }]);
    expect(prompt.modes).toEqual([]);
  });

  // Bug caught: a runner roll (a monster's, or a character the DM rolls for) taking the pick made on the DM's device; the DM's mode is the runner's own source.
  it("is not marked as the character's own roll, so it leaves the device's pick alone", () => {
    const { prompt } = composeD20({ ask, creature: { conditions: [] }, ruleset: "2014", dmMode: "advantage" });
    expect("ownRoll" in prompt).toBe(false);
  });
});

describe("memberD20Extras toggles", () => {
  // Bug caught: a runner roll for a character that has Rage or Draw In on ignoring the toggle.
  it("lists the toggles the character has switched on, and none otherwise", () => {
    expect(memberD20Extras({ ...member, class_choices: { rage_active: true, draw_in_active: false } }, [], null, NO_GEAR).toggles).toEqual(["rage"]);
    expect(memberD20Extras(member, [], null, NO_GEAR).toggles).toEqual([]);
  });
});

describe("modeLine", () => {
  it("names the mode and each reason, and stays silent for a straight roll nothing touched", () => {
    expect(modeLine("disadvantage", ["Poisoned"])).toBe("Disadvantage · Poisoned");
    expect(modeLine("normal", [])).toBeNull();
    expect(modeLine("normal", ["Poisoned (disadvantage)", "DM sets advantage (advantage)"])).toContain("Poisoned (disadvantage)");
  });
});

describe("the asks", () => {
  // Bug caught: a character's plain check not saying it is unproficient, so Jack of All Trades was only offered, never applied.
  it("says a character's plain check is unproficient, and a stat block's says nothing", () => {
    expect(abilityCheckAsk("dex", "DEX", 3, { proficient: false }).test).toEqual({ roll: "check", ability: "dex", proficient: false });
    expect(abilityCheckAsk("dex", "DEX", 3).test).toEqual({ roll: "check", ability: "dex" });
  });

  it("rolls a key the rules do not know with no ability, rather than as Strength", () => {
    expect(abilityKeyOf("luck")).toBeNull();
    expect(abilityCheckAsk("luck", "LCK", 1).test).toEqual({ roll: "check" });
  });

  // Bug caught: "Sleight of Hand" on a stat block missing its skill, so a feature that waits on the skill never matched.
  it("matches a stat block's skill loosely and gives it its ability", () => {
    expect(statBlockSkillAsk("Sleight of Hand", "Sleight of Hand", 5).test).toEqual({ roll: "check", ability: "dex", skill: "sleight_of_hand", proficient: true });
    expect(statBlockSkillAsk("mixology", "Mixology", 2).test).toEqual({ roll: "check", proficient: true });
  });
});

describe("memberD20Extras worn gear", () => {
  const ring: WornGear = {
    slot: "ring",
    attuned: true,
    equipped: true,
    identified: true,
    item: {
      id: "r1",
      name: "Ring of Protection",
      item_type: "ring",
      armor: null,
      mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }], when: { attuned: true } }] },
    } as unknown as Item,
  };
  const saveBonusOf = (extras: ReturnType<typeof memberD20Extras>) => saveRollMode({ creature: { conditions: [], ...extras }, ability: "wis", ruleset: "2014" }).bonus;

  // DMG 2014 ch. 7 "Ring of Protection". Bug caught: the runner's save rolled without the character's gear, one short of the sheet.
  it("adds a worn ring to the runner's save once", () => {
    expect(saveBonusOf(memberD20Extras(member, [], null, { worn: [ring], ready: true }))).toBe(1);
    expect(saveBonusOf(memberD20Extras(member, [], null, NO_GEAR))).toBe(0);
  });

  // Bug caught: a Wild Shaped druid's beast form keeping the ring (the form wears nothing).
  it("leaves the gear out while a Wild Shape form is worn", () => {
    const form = wornForm({ wildshape: { monster_id: "bear" } as never }, [bear]);
    expect(saveBonusOf(memberD20Extras(member, [], form, { worn: [ring], ready: true }))).toBe(0);
  });

  // Bug caught: the runner's Con save and every ability amount read the stored Constitution, so an attuned Amulet of Health changed nothing.
  it("rolls with the scores the worn gear sets, only while attuned", () => {
    const amulet = (attuned: boolean) => ({ worn: [scoreGear("Amulet of Health", "con", 19, attuned)], ready: true });
    expect(memberD20Extras(member, [], null, amulet(true)).abilityScores?.con).toBe(19);
    expect(memberD20Extras(member, [], null, amulet(false)).abilityScores?.con).toBe(12);
  });

  // Bug caught: an inventory still loading read as "wears nothing", so an effect that asks about armour was judged on an empty wardrobe.
  it("says the gear is unknown until the inventory has loaded", () => {
    expect(memberD20Extras(member, [], null, { worn: [], ready: false }).wearing).toBe("unknown");
    expect(memberD20Extras(member, [], null, { worn: [], ready: true }).wearing).toMatchObject({ armor: "none" });
  });
});

describe("an attack's critical range", () => {
  const champion = { feature: { id: "c", name: "Improved Critical" }, mechanics: { passive: [{ kind: "crit_range", from: 19, with: ["weapon"] }] } };
  const compose = (ask: ReturnType<typeof attackAsk>, features: unknown[] = []) =>
    composeD20({ ask, creature: { conditions: [], features: features as never }, ruleset: "2014", dmMode: "normal" });

  // Bug: the runner's PC attack never asked for a range, so a Champion's 19 and a keen blade's 19 were no critical on the DM's side.
  it("takes the character's weapon range and the weapon's own magic, the wider of the two", () => {
    expect(compose(attackAsk("Sword", 5, { with: "weapon" }), [champion]).critFrom).toBe(19);
    expect(compose(attackAsk("Sword", 5, { with: "weapon" }, undefined, 19)).critFrom).toBe(19);
    expect(compose(attackAsk("Sword", 5, { with: "weapon" })).critFrom).toBe(20);
  });

  // Bug: a Champion's weapon range applied to a spell attack, or a keen weapon's to nothing it was made with.
  it("gives a weapon-only range to no spell attack", () => {
    expect(compose(attackAsk("Firebolt", 5, { with: "spell" }), [champion]).critFrom).toBe(20);
  });

  // Bug: a save or a check carried an attack's range, so a Champion's 19 critted a Dexterity save.
  it("leaves a check or a save at 20", () => {
    expect(compose(abilityCheckAsk("dex", "DEX", 3), [champion]).critFrom).toBeUndefined();
  });
});

describe("memberD20Extras hit point maximum follows a raised Constitution", () => {
  const amulet = scoreGear("Amulet of Health", "con", 19, true);
  const maxOf = (extras: ReturnType<typeof memberD20Extras>) => characterHpMax({ member: { max_hp: 40 }, creature: { conditions: [], ...extras }, ruleset: "2014" }).max;
  const tenCon = { ...member, con: 10 };
  // Bug caught: the browser's maximum read the stored Con 10, so an attuned amulet added nothing (+4 a level, level 5 = +20).
  it("adds the modifier gained per level, and nothing unattuned", () => {
    expect(maxOf(memberD20Extras(tenCon, [], null, { worn: [amulet], ready: true }))).toBe(60);
    expect(maxOf(memberD20Extras(tenCon, [], null, { worn: [scoreGear("Amulet of Health", "con", 19, false)], ready: true }))).toBe(40);
  });
  // Bug caught: a Wild Shape form (which leaves the gear out) dropped the +20 from the maximum.
  it("keeps it in a Wild Shape form", () => {
    expect(maxOf(memberD20Extras(tenCon, [], { str: 19, dex: 10, con: 14 }, { worn: [amulet], ready: true }))).toBe(60);
  });
});
