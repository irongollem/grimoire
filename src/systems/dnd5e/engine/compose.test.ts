import { describe, expect, it } from "vitest";
import type { Amount, PassiveEffect, Sourced } from "./effects.types.ts";
import { amountValue, atLevel, composeAbilityScores, composeAc, composeAttacks, composeBonus, composeCarrySize, composeCritRange, composeDefenses, composeHpMax, composeMode, composeSenses, composeSpeed, dedupeBySource, holds, matchesD20, sumAmounts } from "./compose.ts";
import { has, resolveAc, resolveAttacksPerAction, resolveAutoCrit, resolveD20, resolveHpMax, resolveSpeed } from "./resolve.ts";
import { reasonLabels } from "./reasons.ts";
import type { EngineSubject } from "./subject.types.ts";

const subject = (over: Partial<EngineSubject> = {}): EngineSubject => ({
  level: 5,
  proficiencyBonus: 3,
  abilityScores: { str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 10 },
  conditions: [],
  features: [],
  armor: "none",
  shield: null,
  toggles: [],
  speeds: { walk: 30 },
  senses: {},
  size: "medium",
  ...over,
});

const flat = (value: number): Amount => ({ kind: "flat", value });
const from = (id: string, effect: PassiveEffect, classLevel?: number): Sourced => ({ effect, source: { kind: "feature", id, label: id, ...(classLevel === undefined ? {} : { classLevel }) } });
const any = { roll: "any" } as const;
const adv = (id: string) => from(id, { kind: "d20_mode", test: any, mode: "advantage" });
const dis = (id: string) => from(id, { kind: "d20_mode", test: any, mode: "disadvantage" });
const features = (passive: PassiveEffect[], classLevel?: number) => [{ feature: { id: "f", name: "Feat" }, ...(classLevel === undefined ? {} : { classLevel }), mechanics: { passive } }];

describe("composeMode", () => {
  // Bug: folding modes pairwise lets a third source flip a roll that an advantage and a disadvantage had cancelled.
  it("is a straight roll when any advantage meets any disadvantage, whatever the order or the counts", () => {
    const sources = [adv("a"), dis("b"), dis("c"), adv("d"), dis("e")];
    const orders = [sources, [...sources].reverse(), [sources[2]!, sources[0]!, sources[4]!, sources[1]!, sources[3]!]];
    for (const order of orders) expect(composeMode(order).mode).toBe("normal");
  });

  it("is the one mode when only one kind is present, and straight when none", () => {
    expect(composeMode([adv("a"), adv("b")]).mode).toBe("advantage");
    expect(composeMode([dis("a")]).mode).toBe("disadvantage");
    expect(composeMode([]).mode).toBe("normal");
  });

  it("lists every source it counted as a reason", () => {
    expect(composeMode([adv("a"), dis("b")]).reasons.map((r) => r.source.id)).toEqual(["a", "b"]);
  });
});

describe("amounts", () => {
  const s = subject({ trackers: { rule1: 4 } });
  const as = (amount: Amount, classLevel?: number, id = "f") => amountValue(amount, s, { kind: "feature", id, label: id, ...(classLevel === undefined ? {} : { classLevel }) });

  // Bug: Jack of All Trades read as the whole bonus, or as 1.5.
  it("proficiency takes a multiplier and rounds down", () => {
    expect(as({ kind: "proficiency" })).toBe(3);
    expect(as({ kind: "proficiency", multiplier: 0.5 })).toBe(1);
    expect(as({ kind: "proficiency", multiplier: 2 })).toBe(6);
  });

  // Bug: a class feature scaled by the character's total level, so a multiclass character got the wrong figure.
  it("a level amount reads the granting class's level or the character's, as asked", () => {
    expect(as({ kind: "level", of: "class", per: 2 }, 3)).toBe(6);
    expect(as({ kind: "level", of: "character", per: 2 }, 3)).toBe(10);
    expect(as({ kind: "level", of: "class" })).toBe(5);
  });

  it("a table reads the nearest level at or below, and nothing below the first", () => {
    const table: Amount = { kind: "by_level", values: { "1": 1, "5": 2, "11": 3 } };
    expect(as(table, 4)).toBe(1);
    expect(as(table, 5)).toBe(2);
    expect(as(table, 10)).toBe(2);
    expect(as(table, 20)).toBe(3);
    expect(atLevel({ "3": 9 }, 2)).toBeNull();
    expect(as({ kind: "by_level", values: { "3": 9 } }, 2)).toBe(0);
  });

  it("a tracker reads the value stored for its own rule, and 0 when there is none", () => {
    expect(as({ kind: "tracker" }, undefined, "rule1")).toBe(4);
    expect(as({ kind: "tracker" }, undefined, "other")).toBe(0);
  });

  it("a list is summed", () => {
    expect(sumAmounts([flat(8), { kind: "proficiency" }, { kind: "ability", ability: "con" }], s)).toBe(8 + 3 + 2);
  });
});

describe("matchesD20", () => {
  // Bug: a filter on one kind of roll leaking onto another (advantage on Wisdom saves applying to attacks).
  it("matches only the roll kind it names, and `any` matches every one", () => {
    expect(matchesD20({ roll: "save" }, { roll: "attack" })).toBe(false);
    expect(matchesD20({ roll: "attack" }, { roll: "save" })).toBe(false);
    expect(matchesD20(any, { roll: "death_save" })).toBe(true);
    expect(matchesD20({ roll: "death_save" }, { roll: "save", ability: "con" })).toBe(false);
  });

  it("an initiative roll is also a Dex check, a concentration roll a Con save, a death save a save", () => {
    expect(matchesD20({ roll: "check", abilities: ["dex"] }, { roll: "initiative" })).toBe(true);
    expect(matchesD20({ roll: "check", abilities: ["wis"] }, { roll: "initiative" })).toBe(false);
    expect(matchesD20({ roll: "save", abilities: ["con"] }, { roll: "concentration" })).toBe(true);
    expect(matchesD20({ roll: "save" }, { roll: "death_save" })).toBe(true);
    expect(matchesD20({ roll: "save", abilities: ["con"] }, { roll: "death_save" })).toBe(false);
  });

  // Bug: Jack of All Trades applying to a skill the character is proficient in, or to a roll whose proficiency is unknown.
  it("unproficient_only needs a check known not to be proficient", () => {
    const jack = { roll: "check", unproficient_only: true } as const;
    expect(matchesD20(jack, { roll: "check", ability: "str", proficient: false })).toBe(true);
    expect(matchesD20(jack, { roll: "check", ability: "str", proficient: true })).toBe(false);
    expect(matchesD20(jack, { roll: "check", ability: "str" })).toBe(false);
  });

  // Bug: a 2014 Bard's Jack of All Trades lost on an initiative roll asked of the engine, because initiative counted as a check
  // with no stated proficiency; it is a Dexterity check made without proficiency (never one made with a skill).
  it("an initiative roll is an unproficient Dex check: Jack of All Trades covers it, a skill-only one does not", () => {
    expect(matchesD20({ roll: "check", unproficient_only: true }, { roll: "initiative" })).toBe(true);
    expect(matchesD20({ roll: "check", skills: ["stealth"] }, { roll: "initiative" })).toBe(false);
  });

  // Bug: ignoring `skill_only` let a 2024 Bard's Jack of All Trades apply to a plain Strength check and to initiative.
  it("skill_only needs an ability check made with a skill", () => {
    const jack = { roll: "check", unproficient_only: true, skill_only: true } as const;
    expect(matchesD20(jack, { roll: "check", ability: "str", skill: "athletics", proficient: false })).toBe(true);
    expect(matchesD20(jack, { roll: "check", ability: "str", proficient: false })).toBe(false);
    expect(matchesD20(jack, { roll: "initiative" })).toBe(false);
  });

  it("a save `against` matches a roll that names what it resists, ignoring case", () => {
    expect(matchesD20({ roll: "save", against: ["Frightened"] }, { roll: "save", ability: "wis", against: ["frightened"] })).toBe(true);
    expect(matchesD20({ roll: "save", against: ["frightened"] }, { roll: "save", ability: "wis" })).toBe(false);
    expect(matchesD20({ roll: "save", against: ["frightened"] }, { roll: "save", ability: "wis", against: ["poison"] })).toBe(false);
  });

  it("an attack filter reads delivery, what it is made with and the attacker's distance", () => {
    const roll = { roll: "attack", delivery: "melee", with: "weapon", within_five_feet: true } as const;
    expect(matchesD20({ roll: "attack", delivery: "ranged" }, roll)).toBe(false);
    expect(matchesD20({ roll: "attack", with: "spell" }, roll)).toBe(false);
    expect(matchesD20({ roll: "attack", within_five_feet: false }, roll)).toBe(false);
    expect(matchesD20({ roll: "attack", delivery: "melee", with: "weapon", within_five_feet: true }, roll)).toBe(true);
    expect(matchesD20({ roll: "attack", delivery: "melee" }, { roll: "attack" })).toBe(false);
  });

  it("a check filter on skills and abilities needs the roll to state them", () => {
    expect(matchesD20({ roll: "check", skills: ["stealth"] }, { roll: "check", skill: "stealth" })).toBe(true);
    expect(matchesD20({ roll: "check", skills: ["stealth"] }, { roll: "check", ability: "dex" })).toBe(false);
  });
});

describe("bonuses", () => {
  // Bug: a source collected twice (a feature granted by class and by feat) added its bonus twice.
  it("counts one source once, and still adds two different sources", () => {
    const bless = from("bless", { kind: "d20_bonus", test: any, add: [], dice: "1d4" });
    const bonus = from("ring", { kind: "d20_bonus", test: any, add: [flat(1)] });
    const result = composeBonus([bless, bless, bonus, bonus, from("other", { kind: "d20_bonus", test: any, add: [flat(2)] })], subject());
    expect(result.bonus).toBe(3);
    expect(result.dice).toEqual(["1d4"]);
  });

  it("keeps two distinct effects of one source", () => {
    expect(dedupeBySource([from("a", { kind: "d20_bonus", test: any, add: [flat(1)] }), from("a", { kind: "d20_bonus", test: any, add: [flat(2)] })])).toHaveLength(2);
  });

  // The wave-2b case: half proficiency on checks the character is not proficient in, nothing on the others.
  it("Jack of All Trades: half proficiency on an unproficient check only", () => {
    const s = subject({ features: features([{ kind: "d20_bonus", test: { roll: "check", unproficient_only: true }, add: [{ kind: "proficiency", multiplier: 0.5 }] }]) });
    const ctx = { ruleset: "2024" } as const;
    expect(resolveD20(s, { ...ctx, test: { roll: "check", ability: "str", proficient: false } }).value.bonus).toBe(1);
    expect(resolveD20(s, { ...ctx, test: { roll: "check", ability: "str", proficient: true } }).value.bonus).toBe(0);
    expect(resolveD20(s, { ...ctx, test: { roll: "attack" } }).value.bonus).toBe(0);
  });
});

describe("composeAc", () => {
  const unarmored = from("monk", { kind: "ac_base", label: "Unarmored Defense", base: 10, add: [{ kind: "ability", ability: "dex" }, { kind: "ability", ability: "wis" }], allows_shield: false });
  const barbarian = from("barb", { kind: "ac_base", label: "Unarmored Defense", base: 10, add: [{ kind: "ability", ability: "dex" }, { kind: "ability", ability: "con" }], allows_shield: true });

  // Bug: the first base found won, so a lower formula beat a higher one depending on the order the features were granted.
  it("takes the highest valid base, whatever the order", () => {
    const s = subject({ abilityScores: { str: 10, dex: 14, con: 16, int: 10, wis: 10, cha: 10 } });
    expect(composeAc([unarmored, barbarian], s).value).toBe(10 + 2 + 3);
    expect(composeAc([barbarian, unarmored], s).value).toBe(10 + 2 + 3);
  });

  const SHIELD = { label: "Shield", bonus: 2 };

  // Bug: Unarmored Defense kept applying with a shield in hand on top of the shield's bonus, so a monk with a shield had the monk's AC plus the shield.
  // The base that forbids a shield is compared WITHOUT it against the others with it (SRD: a Monk is no Monk without the shield put down), and the shield counts for nothing when it wins.
  it("compares a base that disallows a shield without the shield, against the others with it", () => {
    const strongMonk = subject({ shield: SHIELD, abilityScores: { str: 10, dex: 14, con: 10, int: 10, wis: 18, cha: 10 } });
    const won = composeAc([unarmored], strongMonk);
    expect(won.value).toBe(10 + 2 + 4); // 16 against 10 + 2 + 2 = 14 with the shield
    expect(won.shieldIgnoredBy?.source.id).toBe("monk");
    expect(won.parts.map((p) => p.label)).not.toContain("Shield");
    const weakMonk = subject({ shield: SHIELD, abilityScores: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 } });
    const lost = composeAc([unarmored], weakMonk);
    expect(lost.value).toBe(10 + 2 + 2); // 12 without the shield loses to the plain base with it: 14
    expect(lost.shieldIgnoredBy).toBeNull();
    // Bug caught: the shield added to the base that forbids it while comparing, so 13 + 2 = 15 beat the plain 14 and the monk kept a shield.
    expect(composeAc([unarmored], subject({ shield: SHIELD, abilityScores: { str: 10, dex: 14, con: 10, int: 10, wis: 12, cha: 10 } })).value).toBe(14);
    expect(composeAc([unarmored, barbarian], strongMonk).value).toBe(16);
  });

  it("adds the shield on a base that allows it, then the bonuses, and applies the floors last", () => {
    const bonus = from("ring", { kind: "ac_bonus", add: [flat(1)] });
    const s = subject({ shield: SHIELD });
    expect(composeAc([barbarian], s).value).toBe(10 + 2 + 2 + 2);
    expect(composeAc([barbarian, bonus], s).value).toBe(10 + 2 + 2 + 2 + 1);
    // A floor lifts only a total below it; it does not add.
    expect(composeAc([from("floor", { kind: "ac_floor", value: 20 })], s).value).toBe(20);
    expect(composeAc([from("floor", { kind: "ac_floor", value: 5 })], s).value).toBe(14);
  });

  // Bug caught: a breakdown whose lines did not add up to the total (a floor, a shield or a bonus left out of `parts`), so the sheet's tooltip contradicted the number.
  it("names every line of the number, in order, and the lines sum to the total", () => {
    const s = subject({ shield: SHIELD, abilityScores: { str: 10, dex: 14, con: 16, int: 10, wis: 10, cha: 10 } });
    const bonus = from("ring", { kind: "ac_bonus", add: [flat(1)] });
    const result = composeAc([barbarian, bonus, from("floor", { kind: "ac_floor", value: 25 })], s);
    expect(result.parts).toEqual([
      { label: "Unarmored Defense", value: 10 },
      { label: "Dexterity", value: 2 },
      { label: "Constitution", value: 3 },
      { label: "Shield", value: 2 },
      { label: "ring", value: 1 },
      { label: "floor", value: 7 },
    ]);
    expect(result.parts.reduce((sum, p) => sum + p.value, 0)).toBe(result.value);
    expect(result.value).toBe(25);
  });

  // Bug caught: worn armour read as a bare number, so heavy armour took the Dex modifier, a medium armour's cap was lost or a penalty was capped away.
  it("worn armour sets the base: light takes all of Dex, medium a capped part, heavy none, and the plain base is not an option", () => {
    const dex = (n: number) => ({ str: 10, dex: n, con: 10, int: 10, wis: 10, cha: 10 });
    const worn = (base: number, dexCap: number | null | "none", dexScore: number) => composeAc([], subject({ abilityScores: dex(dexScore), armor: "light", wornArmor: { label: "Armor", base, dexCap } })).value;
    expect(worn(16, "none", 8)).toBe(16);
    expect(worn(11, null, 14)).toBe(13);
    expect(worn(14, 2, 20)).toBe(16);
    expect(worn(14, 2, 8)).toBe(13);
    // Ring mail 14 with Dex 20 is 14, not the 15 the plain base would give: armour replaces it.
    expect(worn(14, "none", 20)).toBe(14);
  });

  it("natural armour competes with worn armour and takes a shield", () => {
    const natural = from("species", { kind: "ac_base", label: "Natural Armor", base: 15, add: [], allows_shield: true });
    const armored = (base: number) => subject({ armor: "heavy", wornArmor: { label: "Chain Mail", base, dexCap: "none" }, shield: SHIELD });
    expect(composeAc([natural], armored(14)).value).toBe(17);
    expect(composeAc([natural], armored(16)).value).toBe(18);
  });

  it("only counts an effect whose `when` holds (a toggle that is off adds nothing)", () => {
    const bonus: PassiveEffect = { kind: "ac_bonus", add: [flat(5)], when: { toggle: "shielded" } };
    expect(resolveAc(subject({ features: features([bonus]) }), { ruleset: "2024" }).value).toBe(12);
    expect(resolveAc(subject({ features: features([bonus]), toggles: ["shielded"] }), { ruleset: "2024" }).value).toBe(17);
  });

  // Bug: Defense had no way to say "any armor at all", so it was a special case in the AC code that read a fighting style by name.
  it("`when.armor: any` holds for any body armour and not for none", () => {
    expect(holds({ armor: "any" }, subject())).toBe(false);
    for (const armor of ["light", "medium", "heavy"] as const) expect(holds({ armor: "any" }, subject({ armor }))).toBe(true);
  });

  it("`when.shield` asks whether a shield is carried", () => {
    expect(holds({ shield: true }, subject({ shield: { label: "Shield", bonus: 2 } }))).toBe(true);
    expect(holds({ shield: false }, subject({ shield: { label: "Shield", bonus: 2 } }))).toBe(false);
    expect(holds({ shield: false }, subject())).toBe(true);
  });

  // Bug: "not heavy" read as "none", so a mage in leather lost the effect.
  it("`when.armor` reads a kind, and not_heavy covers none, light and medium", () => {
    expect(holds({ armor: "none" }, subject())).toBe(true);
    expect(holds({ armor: "heavy" }, subject())).toBe(false);
    for (const armor of ["none", "light", "medium"] as const) expect(holds({ armor: "not_heavy" }, subject({ armor }))).toBe(true);
    expect(holds({ armor: "not_heavy" }, subject({ armor: "heavy" }))).toBe(false);
    expect(holds({ ruleset: "2014" }, subject(), "2024")).toBe(false);
  });
});

describe("composeSpeed", () => {
  const speed = (id: string, op: "add" | "multiply" | "cap" | "as_walk", value: number | null, mode: "walk" | "fly" | "all" = "walk") =>
    from(id, { kind: "speed", mode, op, value: value === null ? [] : [flat(value)] });
  const speeds = (walk = 30) => subject({ speeds: { walk } });

  it("runs base, as_walk, add, multiply, then the lowest cap, whatever the order", () => {
    const effects = [speed("cap", "cap", 20, "fly"), speed("mul", "multiply", 0.5, "fly"), speed("add", "add", 10, "fly"), speed("walk", "as_walk", null, "fly")];
    // fly 0 -> as_walk 30 -> +10 = 40 -> half = 20 -> cap 20
    expect(composeSpeed(effects, speeds(), "fly").value).toBe(20);
    expect(composeSpeed([...effects].reverse(), speeds(), "fly").value).toBe(20);
  });

  // Bug: a cap applied before an add let a bonus lift Speed above a Grappled creature's 0.
  it("applies the lowest cap after the bonuses (Grappled is cap 0)", () => {
    expect(composeSpeed([speed("boots", "add", 10), speed("grappled", "cap", 0), speed("slowed", "cap", 15)], speeds(), "walk").value).toBe(0);
    expect(composeSpeed([speed("a", "cap", 25), speed("b", "cap", 15)], speeds(), "walk").value).toBe(15);
  });

  // Bug: a Speed penalty larger than the base showed a negative number of feet.
  it("never goes below 0", () => {
    expect(composeSpeed([speed("exhaustion", "add", -50)], speeds(), "walk").value).toBe(0);
  });

  it("rounds a halved odd speed down, and ignores another movement's effects", () => {
    expect(composeSpeed([speed("half", "multiply", 0.5)], speeds(35), "walk").value).toBe(17);
    expect(composeSpeed([speed("fly", "add", 10, "fly")], speeds(), "walk").value).toBe(30);
  });

  it("an effect on `all` movements reaches every one", () => {
    const s = subject({ speeds: { walk: 30, fly: 60 } });
    expect(composeSpeed([speed("slow", "add", -10, "all")], s, "fly").value).toBe(50);
    expect(composeSpeed([speed("slow", "add", -10, "all")], s, "walk").value).toBe(20);
  });

  it("resolves through the creature's conditions", () => {
    expect(resolveSpeed(subject({ conditions: [{ name: "Grappled" }] }), { ruleset: "2024" }).value).toBe(0);
    expect(resolveSpeed(subject(), { ruleset: "2024" }).value).toBe(30);
  });
});

describe("speed: as_walk, the Strength limit and armor_speed_exempt", () => {
  const sp = (id: string, op: "add" | "multiply" | "cap" | "as_walk", value: number | null, mode: "walk" | "fly" | "climb" | "all", extra: Partial<PassiveEffect> = {}, kind: "feature" | "item" = "feature"): Sourced => ({
    effect: { kind: "speed", mode, op, value: value === null ? [] : [flat(value)], ...extra } as PassiveEffect,
    source: { kind, id, label: id },
  });
  const s = (speeds: EngineSubject["speeds"], over: Partial<EngineSubject> = {}) => subject({ speeds, ...over });

  // Bug: a climb speed "equal to your Speed" ignored a walking bonus (Roving: 30 + 10), giving 30.
  it("as_walk follows the walking speed with the adds that apply to walking", () => {
    const r = composeSpeed([sp("roving", "as_walk", null, "climb"), sp("add", "add", 10, "walk")], s({ walk: 30 }), "climb");
    expect(r.value).toBe(40);
    expect(r.reasons.map((x) => x.source.id)).toEqual(["roving", "add"]);
  });

  // Bug: an add on every movement was counted in the walking speed AND again on top, giving 50.
  it("does not add an all-movement bonus a second time on top of the walking speed", () => {
    expect(composeSpeed([sp("roving", "as_walk", null, "climb"), sp("boost", "add", 10, "all")], s({ walk: 30 }), "climb").value).toBe(40);
  });

  // Bug: as_walk replaced a movement's own better base, so a 60 ft climber dropped to the walk.
  it("a movement with a better base of its own keeps it", () => {
    const r = composeSpeed([sp("roving", "as_walk", null, "climb"), sp("add", "add", 10, "walk")], s({ walk: 30, climb: 50 }), "climb");
    expect(r.value).toBe(50);
    expect(r.reasons.map((x) => x.source.id)).not.toContain("roving");
  });

  // Bug: the walk total was compared with the movement's bare base, so an all-movement bonus lifted the walk but not the climb it was weighed against.
  it("weighs the walking speed against the movement's own base with its adds", () => {
    expect(composeSpeed([sp("roving", "as_walk", null, "climb"), sp("boost", "add", 10, "all")], s({ walk: 30, climb: 35 }), "climb").value).toBe(45);
  });

  // Bug: a walk bonus counted for the walk-equal movement but a movement's own add vanished when as_walk won.
  it("a bonus of the movement's own mode still joins the walking speed", () => {
    expect(composeSpeed([sp("roving", "as_walk", null, "climb"), sp("c", "add", 5, "climb")], s({ walk: 30 }), "climb").value).toBe(35);
  });

  // Bug: the cap ran before as_walk, so a stopped creature kept a climb speed.
  it("a cap still applies after as_walk", () => {
    expect(composeSpeed([sp("roving", "as_walk", null, "climb"), sp("stop", "cap", 0, "all")], s({ walk: 30 }), "climb").value).toBe(0);
  });

  // Bug: the armor-heavy `when.armor: light_or_none` was matched as an exact kind, so medium armor still allowed flight.
  it("light_or_none holds for no armor and light, not for medium or heavy", () => {
    for (const armor of ["none", "light"] as const) expect(holds({ armor: "light_or_none" }, subject({ armor }))).toBe(true);
    for (const armor of ["medium", "heavy"] as const) expect(holds({ armor: "light_or_none" }, subject({ armor }))).toBe(false);
  });

  // Bug: a Strength-limited effect applied to a creature strong enough for the armor.
  it("strength_below holds only while the Strength score is under the limit", () => {
    const str = (n: number) => subject({ abilityScores: { str: n, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } });
    expect(holds({ strength_below: 13 }, str(12))).toBe(true);
    expect(holds({ strength_below: 13 }, str(13))).toBe(false);
  });

  const armorPenalty = (id = "plate") => sp(id, "add", -10, "all", { when: { strength_below: 15 } }, "item");
  const exempt: Sourced = { effect: { kind: "armor_speed_exempt" }, source: { kind: "feature", id: "dwarf", label: "Dwarf" } };

  // Bug: the Dwarf was slowed by heavy armor it is too weak for.
  it("armor_speed_exempt drops a Strength-limited penalty from an item, and names the exemption", () => {
    expect(composeSpeed([armorPenalty()], s({ walk: 25 }), "walk").value).toBe(15);
    const r = composeSpeed([armorPenalty(), exempt], s({ walk: 25 }), "walk");
    expect(r.value).toBe(25);
    expect(r.reasons).toContain(exempt);
  });

  // Bug: the exemption swallowed every penalty: a feature's slow, an item's flat penalty with no Strength limit.
  it("armor_speed_exempt leaves other slowing alone", () => {
    const flatItem = sp("boots", "add", -5, "walk", {}, "item");
    const slow = sp("slow", "add", -10, "walk", { when: { strength_below: 15 } }, "feature");
    expect(composeSpeed([exempt, flatItem, slow], s({ walk: 30 }), "walk").value).toBe(15);
    expect(composeSpeed([exempt, armorPenalty()], s({ walk: 30 }, {}), "walk").reasons).not.toContainEqual(expect.objectContaining({ source: expect.objectContaining({ id: "plate" }) }));
  });

  // Bug: an exempted penalty still lowered a walk-equal movement, because the walking total was built from unfiltered effects.
  it("an exempted penalty does not slow an as_walk movement either", () => {
    expect(composeSpeed([sp("roving", "as_walk", null, "climb"), armorPenalty(), exempt], s({ walk: 30 }), "climb").value).toBe(30);
    expect(composeSpeed([sp("roving", "as_walk", null, "climb"), armorPenalty()], s({ walk: 30 }), "climb").value).toBe(20);
  });
});

describe("best value wins", () => {
  // Bug: the last source decided, so a weaker darkvision granted later shrank a stronger one.
  it("senses take the best range per sense, and keep the creature's own when better", () => {
    const effects = [from("a", { kind: "sense", sense: "darkvision", feet: 120 }), from("b", { kind: "sense", sense: "darkvision", feet: 60 })];
    expect(composeSenses(effects, {}).value).toEqual({ darkvision: 120 });
    expect(composeSenses(effects.reverse(), { darkvision: 200, blindsight: 10 }).value).toEqual({ darkvision: 200, blindsight: 10 });
  });

  it("attacks per action: the most at the class level, never below the base", () => {
    const table = from("ef", { kind: "attacks_per_action", count: { "5": 2, "11": 3 } }, 11);
    const other = from("other", { kind: "attacks_per_action", count: { "1": 2 } });
    expect(composeAttacks([table, other], subject(), 1).value).toBe(3);
    expect(composeAttacks([from("ef", { kind: "attacks_per_action", count: { "5": 2, "11": 3 } }, 8)], subject(), 1).value).toBe(2);
    expect(composeAttacks([from("ef", { kind: "attacks_per_action", count: { "5": 2 } }, 4)], subject(), 1).value).toBe(1);
    expect(composeAttacks([other], subject(), 4).value).toBe(4);
  });

  // Bug: Thirsting Blade-style extra attacks counted for every weapon.
  it("an `only` effect counts only for the kind of attack asked about", () => {
    const features2 = features([{ kind: "attacks_per_action", count: { "1": 2 }, only: "pact_weapon" }]);
    expect(resolveAttacksPerAction(subject({ features: features2 }), { ruleset: "2024" }).value).toBe(1);
    expect(resolveAttacksPerAction(subject({ features: features2 }), { ruleset: "2024", attacksWith: "pact_weapon" }).value).toBe(2);
  });

  it("crit range: the lowest threshold", () => {
    expect(composeCritRange([from("a", { kind: "crit_range", from: 19 }), from("b", { kind: "crit_range", from: 18 })]).value).toBe(18);
    expect(composeCritRange([]).value).toBe(20);
  });

  it("carry size: the biggest step, capped at the largest size", () => {
    expect(composeCarrySize([from("a", { kind: "size", purpose: "carry", steps: 1 })], "medium").value).toBe("large");
    expect(composeCarrySize([from("a", { kind: "size", purpose: "carry", steps: 3 })], "huge").value).toBe("gargantuan");
  });
});

describe("hit point maximum", () => {
  it("sums each source once, from the character's figures", () => {
    const tough = from("tough", { kind: "hp_max", add: [{ kind: "level", of: "character", per: 2 }] });
    const s = subject({ features: [{ feature: { id: "tough", name: "Tough" }, mechanics: { passive: [tough.effect] } }] });
    expect(resolveHpMax(s, { ruleset: "2024" }, 30).value).toBe(40);
  });

  // Bug: a multiplier applied before the adds, or to the adds alone, so Exhaustion 4 halved 30 + 10 to 25 or 35.
  it("multiplies after every add, rounds down and stays at 1 or more", () => {
    const tough = from("tough", { kind: "hp_max", add: [{ kind: "flat", value: 10 }] });
    const half = from("half", { kind: "hp_max_multiply", factor: 0.5 });
    expect(composeHpMax([half, tough], subject(), 31).value).toBe(20);
    expect(composeHpMax([half], subject(), 1).value).toBe(1);
  });
});

describe("composeDefenses", () => {
  // Bug caught: the flat union ("fire" once) threw away which source gave it and what it was "unless", so a nonmagical resistance read as a plain one.
  it("keeps one grant per source with its qualifiers, never merged", () => {
    const effects = [
      from("a", { kind: "defense", level: "resistance", damage_types: ["fire", "cold"] }),
      from("b", { kind: "defense", level: "resistance", damage_types: ["bludgeoning"], unless: ["magical"] }),
      from("c", { kind: "defense", level: "resistance", damage_types: ["all"], except: ["psychic"] }),
      from("d", { kind: "condition_immunity", conditions: ["Poisoned"] }),
    ];
    const { damage, conditions } = composeDefenses(effects).value;
    expect(damage.map((g) => [g.source.id, g.damage_types, g.unless, g.except])).toEqual([
      ["a", ["fire", "cold"], undefined, undefined],
      ["b", ["bludgeoning"], ["magical"], undefined],
      ["c", ["all"], undefined, ["psychic"]],
    ]);
    expect(conditions.map((c) => [c.name, c.source.id])).toEqual([["Poisoned", "d"]]);
  });

  // Bug caught: one source collected twice (a feature and the same feature granted again) counted twice in the list a screen shows.
  it("lists a source's same effect once", () => {
    const e = from("a", { kind: "defense", level: "immunity", damage_types: ["poison"] });
    expect(composeDefenses([e, e]).value.damage).toHaveLength(1);
  });
});

describe("resolveD20 over features and a target", () => {
  // Bug: a filtered effect applied to every roll (advantage on Wisdom saves leaking onto attacks).
  it("applies a filtered effect only to the tests it names", () => {
    const s = subject({ features: features([{ kind: "d20_mode", mode: "advantage", test: { roll: "save", abilities: ["wis"] } }]) });
    expect(resolveD20(s, { ruleset: "2024", test: { roll: "save", ability: "wis" } }).value.mode).toBe("advantage");
    expect(resolveD20(s, { ruleset: "2024", test: { roll: "save", ability: "dex" } }).value.mode).toBe("normal");
    expect(resolveD20(s, { ruleset: "2024", test: { roll: "attack" } }).value.mode).toBe("normal");
  });

  // Bug: the target's `against` effects were read as the attacker's own, or ignored.
  it("reads the target's `against` effects only when the target is passed, and never the bearer's own", () => {
    const target = subject({ conditions: [{ name: "Paralyzed" }] });
    const attacker = subject({ conditions: [{ name: "Paralyzed" }] });
    expect(resolveD20(attacker, { ruleset: "2024", test: { roll: "attack" } }).value.mode).toBe("normal");
    expect(resolveD20(subject(), { ruleset: "2024", test: { roll: "attack" }, target }).value.mode).toBe("advantage");
    expect(resolveD20(subject(), { ruleset: "2024", test: { roll: "check", ability: "str" }, target }).value.mode).toBe("normal");
  });

  it("names the condition as the reason", () => {
    const r = resolveD20(subject({ conditions: [{ name: "Poisoned" }] }), { ruleset: "2024", test: { roll: "attack" } });
    expect(r.value.mode).toBe("disadvantage");
    expect(r.reasons.map((x) => x.source.label)).toEqual(["Poisoned"]);
  });

  it("a floor on the natural roll is the highest one that applies", () => {
    const s = subject({ features: features([{ kind: "d20_floor", test: { roll: "check" }, min_die: 10 }, { kind: "d20_floor", test: { roll: "check", skills: ["stealth"] }, min_die: 15 }]) });
    expect(resolveD20(s, { ruleset: "2024", test: { roll: "check", skill: "stealth" } }).value.floor).toBe(15);
    expect(resolveD20(s, { ruleset: "2024", test: { roll: "check", skill: "arcana" } }).value.floor).toBe(10);
    expect(resolveD20(s, { ruleset: "2024", test: { roll: "attack" } }).value.floor).toBeNull();
  });
});

describe("auto-crit against and unlocks", () => {
  // Bug: a hit from across the room on a Paralyzed target counted as automatically critical.
  it("a hit on a Paralyzed target is critical from within 5 ft only", () => {
    const target = subject({ conditions: [{ name: "Paralyzed" }] });
    const crit = (within?: boolean) => resolveAutoCrit(subject(), { ruleset: "2024", test: { roll: "attack", within_five_feet: within }, target }).value;
    expect(crit(true)).toBe(true);
    expect(crit(false)).toBe(false);
    expect(crit(undefined)).toBe(false);
    expect(resolveAutoCrit(subject(), { ruleset: "2024", test: { roll: "attack", within_five_feet: true }, target: subject() }).value).toBe(false);
    expect(resolveAutoCrit(subject(), { ruleset: "2024", test: { roll: "attack", within_five_feet: true } }).value).toBe(false);
  });

  it("an `against` auto-crit with no distance applies from anywhere", () => {
    const target = subject({ features: features([{ kind: "auto_crit_against", side: "against" }]) });
    expect(resolveAutoCrit(subject(), { ruleset: "2024", test: { roll: "attack", within_five_feet: false }, target }).value).toBe(true);
  });

  it("has() reads the unlock system and names the holder", () => {
    const s = subject({ features: features([{ kind: "unlocks", system: "wild_shape" }]) });
    expect(has("wild_shape", s, { ruleset: "2024" }).value).toBe(true);
    expect(has("disguise", s, { ruleset: "2024" }).value).toBe(false);
  });
});

describe("composeAbilityScores", () => {
  const stored = { str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 10 };
  const atLeast = (id: string, ability: "str" | "con", value: number) => from(id, { kind: "ability_score", ability, op: "at_least", value });
  const add = (id: string, value: number, max?: number) => from(id, { kind: "ability_score", ability: "str", op: "add", value, ...(max === undefined ? {} : { max }) });
  const str = (effects: Sourced[], base = 10, s = subject()) => composeAbilityScores({ ...stored, str: base }, effects, s)["str"];

  // Bug: an at_least that assigned its value lowered a score already above it (a 20 Con read 19 under the amulet).
  it("an at least never lowers a higher score", () => {
    expect(composeAbilityScores({ ...stored, con: 20 }, [atLeast("amulet", "con", 19)], subject()).con.value).toBe(20);
    expect(composeAbilityScores(stored, [atLeast("amulet", "con", 19)], subject()).con.value).toBe(19);
  });
  // Bug: the effect for one ability moved every ability.
  it("moves only its own ability", () => {
    const out = composeAbilityScores(stored, [atLeast("amulet", "con", 19)], subject());
    expect(out.str.value).toBe(10);
    expect(out.con.reasons).toHaveLength(1);
    expect(out.str.reasons).toEqual([]);
  });
  // Bug: the cap was ignored, or an add lowered a score already above its max (a 23 read 22).
  it("an add stops at its maximum and never lowers a score above it", () => {
    expect(str([add("tome", 2, 22)], 21).value).toBe(22);
    expect(str([add("tome", 2, 22)], 23).value).toBe(23);
    expect(str([add("tome", 2)], 21).value).toBe(23);
  });
  // Bug: the adds were not summed, or one source's cap was ignored.
  it("sums adds, each under its own maximum", () => {
    expect(str([add("a", 2), add("b", 2)]).value).toBe(14);
    expect(str([add("a", 2, 11), add("b", 2, 11)]).value).toBe(11);
  });
  // Bug: an Ioun stone's "to a maximum of 20" held back another item's uncapped +2 (18 read 20, not 22).
  it("caps an add by its own maximum, not another's", () => {
    expect(str([add("ioun", 2, 20), add("armor", 2)], 18).value).toBe(22);
    expect(str([add("armor", 2), add("ioun", 2, 20)], 18).value).toBe(22);
    expect(str([add("ioun", 2, 20), add("armor", 2)], 18).reasons.map((r) => r.source.id).sort()).toEqual(["armor", "ioun"]);
  });
  // Bug: the floor was applied before the adds, so a belt of 21 plus a +2 tome read 23 instead of the larger of 21 and 12.
  it("takes the larger of the capped add and every at least", () => {
    expect(str([add("tome", 2), atLeast("belt", "str", 21)]).value).toBe(21);
    expect(str([add("tome", 2), atLeast("belt", "str", 11)], 10).value).toBe(12);
    expect(str([atLeast("a", "str", 19), atLeast("b", "str", 21)]).value).toBe(21);
  });
  // Bug: one item collected twice (worn and attuned lists) added its bonus twice.
  it("counts one source once", () => {
    expect(str([add("tome", 2), add("tome", 2)]).value).toBe(12);
  });
  // Bug: an effect that does not hold (a toggle that is off) was applied anyway.
  it("ignores an effect whose when does not hold", () => {
    const gated = from("rage", { kind: "ability_score", ability: "str", op: "add", value: 4, when: { toggle: "raging" } });
    expect(str([gated]).value).toBe(10);
    expect(str([gated], 10, subject({ toggles: ["raging"] })).value).toBe(14);
  });
  // Bug: a Wild Shape or an effect against the bearer changed the bearer's own score.
  it("ignores an effect aimed at others", () => {
    expect(str([from("x", { kind: "ability_score", ability: "str", op: "add", value: 4, side: "against" })]).value).toBe(10);
  });
  // Bug: the reason beside the score was blank.
  it("names the source and what it does", () => {
    expect(reasonLabels(str([atLeast("Amulet of Health", "str", 19)]).reasons)).toEqual(["Amulet of Health (Strength at least 19)"]);
  });
});
