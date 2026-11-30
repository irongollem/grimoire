/**
 * What the creature's own features do to its rolls in a fight (#911 wave 4): the context's `creatureFor` hands them to the
 * engine, and every roll (attack, save, concentration, repeat save, break free) is asked of the one resolver. Each expected
 * number is worked out in the comment above it. PHB 2014 means the 2014 Player's Handbook.
 */
import { describe, expect, it } from "vitest";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import type { StatBlockEntry } from "@/types/statBlock.types";
import { situational } from "@/systems/dnd5e/engine/situation";
import { combatant } from "../fightTestKit";
import { resolveAttackOn } from "./attack";
import { resolveBreakFreeOn } from "./breakFree";
import { resolveConcentrationOn, resolveConditionSaveOn } from "./conditionSaves";
import { resolveSaveOn, rollSaves } from "./saves";
import { bite, scripted, table, victim, wolf } from "./resolutionTestKit";

const feature = (name: string, passive: PassiveEffect[]): EngineFeature[] => [{ feature: { id: name.toLowerCase(), name }, mechanics: { passive } }];

describe("an attack asks the engine with the attacker's features", () => {
  // A feature's advantage on melee attacks reaches the roll: two d20s are asked, and the reason names the feature.
  // Bug caught: the fight read conditions only, so a feature never gave advantage in a fight.
  it("a feature's advantage is asked as advantage and named", async () => {
    const s = scripted([[4, 15], [3]]);
    const t = table([wolf(), victim({ ac: "13" })], {
      dice: s.dice,
      creature: { wolf: { features: feature("Pack Tactics", [{ kind: "d20_mode", test: { roll: "attack", delivery: "melee" }, mode: "advantage" }]) } },
    });
    const done = await resolveAttackOn(t.ctx, { attacker: t.get("wolf"), entry: bite("1d6"), target: t.get("victim"), withinFiveFeet: true });
    expect(s.asks[0].mode).toBe("advantage");
    expect(done.outcome.reasons).toEqual(["Pack Tactics"]);
    expect(done.outcome.natural).toBe(15);
  });

  // Dice a feature adds are rolled after the d20, once, labelled by the feature: d20 8 + 4 + a d4 of 3 = 15 meets AC 15.
  // Bug caught: the d20 answer's dice were never rolled, so only Bless's boon (a condition) could add a die.
  it("rolls the dice a feature adds, labelled by it, after the d20", async () => {
    const s = scripted([[8], [3], [4]]);
    const t = table([wolf(), victim({ ac: "15" })], {
      dice: s.dice,
      creature: { wolf: { features: feature("Inspiring Aura", [{ kind: "d20_bonus", test: { roll: "attack" }, add: [], dice: "1d4" }]) } },
    });
    const done = await resolveAttackOn(t.ctx, { attacker: t.get("wolf"), entry: bite("1d6"), target: t.get("victim"), withinFiveFeet: true });
    expect(s.asks[1]).toMatchObject({ counts: { 4: 1 }, label: "Inspiring Aura (attack)", rollerId: "wolf" });
    expect(done.summary).toMatchObject({ natural: 8, total: 15, hit: true });
  });

  // A floor of 10 raises a natural 4 to 10 for the total (10 + 4 = 14 hits AC 14); a natural 1 still misses on the die as it fell.
  // Bug caught: the floor moved the natural roll, so a 1 could hit, or it was never applied to the total.
  it("a floor raises the die the total uses, not the natural 1", async () => {
    const floor = feature("Steady Aim", [{ kind: "d20_floor", test: { roll: "attack" }, min_die: 10 }]);
    const raised = scripted([[4], [2]]);
    const t = table([wolf(), victim({ ac: "14" })], { dice: raised.dice, creature: { wolf: { features: floor } } });
    const done = await resolveAttackOn(t.ctx, { attacker: t.get("wolf"), entry: bite("1d6"), target: t.get("victim"), withinFiveFeet: true });
    expect(done.summary).toMatchObject({ natural: 4, total: 14, hit: true });

    const one = scripted([[1]]);
    const t2 = table([wolf(), victim({ ac: "5" })], { dice: one.dice, creature: { wolf: { features: floor } } });
    const missed = await resolveAttackOn(t2.ctx, { attacker: t2.get("wolf"), entry: bite("1d6"), target: t2.get("victim"), withinFiveFeet: true });
    expect(missed.summary).toMatchObject({ natural: 1, fumble: true, hit: false });
  });

  // Bug caught: an effect that waits on what the attack is made with was applied (or dropped) without telling the DM.
  it("offers an effect that names a weapon or a spell the structure does not say, and applies it when the caller states it", async () => {
    const spellOnly = feature("Spell Sniper", [{ kind: "d20_mode", test: { roll: "attack", with: "spell" }, mode: "advantage" }]);
    const unstated = scripted([[10], [3]]);
    const t = table([wolf(), victim()], { dice: unstated.dice, creature: { wolf: { features: spellOnly } } });
    const done = await resolveAttackOn(t.ctx, { attacker: t.get("wolf"), entry: bite("1d6"), target: t.get("victim"), withinFiveFeet: true });
    expect(done.outcome.mode).toBe("normal");
    expect(done.outcome.offers.map((o) => o.source.label)).toEqual(["Spell Sniper"]);

    const stated = scripted([[10, 12], [3]]);
    const t2 = table([wolf(), victim()], { dice: stated.dice, creature: { wolf: { features: spellOnly } } });
    const spell = await resolveAttackOn(t2.ctx, { attacker: t2.get("wolf"), entry: bite("1d6"), target: t2.get("victim"), withinFiveFeet: true, with: "spell" });
    expect(spell.outcome.mode).toBe("advantage");
    expect(spell.outcome.offers).toEqual([]);
  });
});

describe("the dice are asked with every source undecided", () => {
  // A Poisoned attacker the DM sets to advantage rolls straight: `mode` is that decision (the server's), `modes` is the sources
  // (advantage from the DM, disadvantage from Poisoned) so a browser that adds the player's pick composes it once with them.
  // Bug caught: only the decided mode was handed on, so a player's pick had to be combined with a decision already made.
  it("lists each source of the mode beside the mode they compose to", async () => {
    const s = scripted([[10], [3]]);
    const t = table([combatant("wolf", { hp: 11, max_hp: 11, conditions: [{ name: "Poisoned" }] }), victim()], { dice: s.dice });
    await resolveAttackOn(t.ctx, { attacker: t.get("wolf"), entry: bite("1d6"), target: t.get("victim"), withinFiveFeet: true, dmMode: "advantage" });
    expect(s.asks[0]).toMatchObject({ mode: "normal", modes: ["advantage", "disadvantage"] });
  });
  it("a roll no source touches says so with an empty list, and a damage roll carries none", async () => {
    const s = scripted([[10], [3]]);
    const t = table([wolf(), victim()], { dice: s.dice });
    await resolveAttackOn(t.ctx, { attacker: t.get("wolf"), entry: bite("1d6"), target: t.get("victim"), withinFiveFeet: true });
    expect(s.asks[0].modes).toEqual([]);
    expect(s.asks[1].modes).toBeUndefined();
  });
});

const spellOnly = feature("Spell Sniper", [{ kind: "d20_mode", test: { roll: "attack", with: "spell" }, mode: "advantage" }]);

describe("offers the DM accepted join the roll", () => {
  // Bug caught: ticking an offer changed nothing, because the accepted effects never reached the answer the dice were asked from.
  it("an accepted attack offer is rolled with its advantage and is no longer offered", async () => {
    const s = scripted([[10, 12], [3]]);
    const t = table([wolf(), victim()], { dice: s.dice, creature: { wolf: { features: spellOnly } } });
    const first = scripted([[10], [3]]);
    const t0 = table([wolf(), victim()], { dice: first.dice, creature: { wolf: { features: spellOnly } } });
    const offered = await resolveAttackOn(t0.ctx, { attacker: t0.get("wolf"), entry: bite("1d6"), target: t0.get("victim"), withinFiveFeet: true });
    const again = await resolveAttackOn(t.ctx, { attacker: t.get("wolf"), entry: bite("1d6"), target: t.get("victim"), withinFiveFeet: true, accepted: offered.outcome.offers });
    expect(again.outcome.mode).toBe("advantage");
    expect(again.outcome.offers).toEqual([]);
  });
  // A save in a fight states what it resists, so its own offers are rare; what the DM ticked still joins that target's save only.
  // Bug caught: accepted effects were applied to every target of the save, or to none.
  it("an accepted effect joins that target's save only", async () => {
    const plain: StatBlockEntry = { name: "Gaze", description: "", structured: { kind: "save", source: "manual", save: { ability: "wis", dc: 13, fail: [], success: "none", conditions: [] } } };
    const s = scripted([[5, 6], [5]]);
    const t = table([wolf(), combatant("a", { hp: 9, max_hp: 9 }), combatant("b", { hp: 9, max_hp: 9 })], { dice: s.dice, bonus: { a: 0, b: 0 } });
    const [a, b] = await rollSaves(t.ctx, { entry: plain, targets: [t.get("a"), t.get("b")], accepted: { a: [situational("ticked", "Ticked by the DM", "advantage")] } });
    expect([a.mode, b.mode]).toEqual(["advantage", "normal"]);
    expect(a.reasons).toEqual(["Ticked by the DM"]);
  });
});

describe("what an attack is made with, read from its printed line", () => {
  // Bug caught: a spell-only effect was offered on a "Ranged Spell Attack" entry, though the entry says what it is.
  it("applies an effect for spell attacks when the entry says it is one, and offers it when the entry does not say", async () => {
    const spell = { ...bite("1d6"), description: "Ranged Spell Attack: +5 to hit, range 120 ft." };
    const s = scripted([[10, 12], [3]]);
    const t = table([wolf(), victim()], { dice: s.dice, creature: { wolf: { features: spellOnly } } });
    const done = await resolveAttackOn(t.ctx, { attacker: t.get("wolf"), entry: spell, target: t.get("victim"), withinFiveFeet: true });
    expect(done.outcome.mode).toBe("advantage");
    expect(done.outcome.offers).toEqual([]);
  });
});

describe("a save asks the engine with what it resists", () => {
  const fear: StatBlockEntry = {
    name: "Terrify", description: "",
    structured: { kind: "save", source: "manual", save: { ability: "wis", dc: 13, fail: [{ dice: "1d6", type: "psychic" }], success: "none", conditions: [{ name: "Frightened" }] } },
  };
  const brave = feature("Brave", [{ kind: "d20_mode", test: { roll: "save", against: ["frightened"] }, mode: "advantage" }]);
  const resilient = feature("Poison Resilience", [{ kind: "d20_mode", test: { roll: "save", against: ["poison"] }, mode: "advantage" }]);

  // PHB 2014 Halfling "Brave": advantage on saves against being frightened. The save imposes Frightened, so it applies.
  // Bug caught: the save never said what it resisted, so "against" effects never applied or were silently offered.
  it("applies advantage against the condition the save imposes, and nothing against a type it does not deal", async () => {
    const s = scripted([[5, 14], [3]]);
    const t = table([wolf(), combatant("v", { hp: 40, max_hp: 40 })], { dice: s.dice, bonus: { v: 0 }, creature: { v: { features: brave } } });
    const [result] = await rollSaves(t.ctx, { entry: fear, targets: [t.get("v")] });
    expect(result.mode).toBe("advantage");
    expect(result.reasons).toEqual(["Brave"]);
    expect(result.offers).toEqual([]);

    const other = scripted([[5]]);
    const t2 = table([wolf(), combatant("v", { hp: 40, max_hp: 40 })], { dice: other.dice, bonus: { v: 0 }, creature: { v: { features: resilient } } });
    const [plain] = await rollSaves(t2.ctx, { entry: fear, targets: [t2.get("v")] });
    expect(plain.mode).toBe("normal");
    expect(plain.offers).toEqual([]);
  });

  // The spell is magic when the caller says so: a feature that gives advantage against magic reaches it.
  it("adds magic to what the save resists when the caller says the effect is magical", async () => {
    const gnome = feature("Magic Resistance", [{ kind: "d20_mode", test: { roll: "save", against: ["magic"] }, mode: "advantage" }]);
    const s = scripted([[5, 6]]);
    const t = table([wolf(), combatant("v", { hp: 40, max_hp: 40 })], { dice: s.dice, bonus: { v: 0 }, creature: { v: { features: gnome } } });
    const [result] = await rollSaves(t.ctx, { entry: fear, targets: [t.get("v")], magical: true });
    expect(result.mode).toBe("advantage");
  });

  // Bug caught: 2024 Exhaustion forgotten on a save: -4 at level 2 turns d20 10 + 4 = 14 (meets DC 14) into 10, a failure.
  it("pays the 2024 Exhaustion penalty on the save", async () => {
    const entry: StatBlockEntry = { ...fear, structured: { kind: "save", source: "manual", save: { ability: "wis", dc: 14, fail: [{ dice: "1d6", type: "psychic" }], success: "none", conditions: [] } } };
    const s = scripted([[10], [3]]);
    const t = table([wolf(), combatant("v", { hp: 40, max_hp: 40, conditions: [{ name: "Exhaustion", level: 2 }] })], { dice: s.dice, bonus: { v: 4 }, ruleset: "2024" });
    const done = await resolveSaveOn(t.ctx, { attacker: t.get("wolf"), entry, targets: [t.get("v")] });
    expect(done.summary.targets[0]).toMatchObject({ total: 10, success: false });
  });

  // Bug caught: a feature's dice and floor on saves reached only the d20, not the total.
  it("rolls the dice a feature adds to saves and applies its floor to the total", async () => {
    const blessed = feature("Guidance", [{ kind: "d20_bonus", test: { roll: "save" }, add: [], dice: "1d4" }, { kind: "d20_floor", test: { roll: "save" }, min_die: 8 }]);
    const s = scripted([[3], [2], [3]]);
    const t = table([wolf(), combatant("v", { hp: 40, max_hp: 40 })], { dice: s.dice, bonus: { v: 1 }, creature: { v: { features: blessed } } });
    const done = await resolveSaveOn(t.ctx, { attacker: t.get("wolf"), entry: fear, targets: [t.get("v")] });
    expect(s.asks[1]).toMatchObject({ counts: { 4: 1 }, label: "Guidance (save)", rollerId: "v" });
    // floor 8 + bonus 1 + d4 2 = 11 < 13
    expect(done.summary.targets[0]).toMatchObject({ natural: 3, total: 11, success: false });
  });
});

describe("concentration, repeat saves and breaking free ask the engine", () => {
  const con = feature("War Caster", [{ kind: "d20_mode", test: { roll: "save", abilities: ["con"] }, mode: "advantage" }]);

  // Bug caught: the concentration save read only conditions, so War Caster's advantage on Constitution saves never reached it.
  it("a concentration check is a Constitution save for the creature's features", async () => {
    const mage = combatant("mage", { hp: 20, max_hp: 20, concentration: { spellId: null, spellName: "Bless", castAtLevel: 1, startedRound: 1, appliedEffectIds: [] } });
    const s = scripted([[4, 13]]);
    const t = table([mage], { dice: s.dice, bonus: { mage: 3 }, creature: { mage: { features: con } } });
    const out = await resolveConcentrationOn(t.ctx, { target: t.get("mage"), damage: 20 });
    expect(s.asks[0].mode).toBe("advantage");
    expect(out.summary).toMatchObject({ natural: 13, total: 16, maintained: true });
  });

  // A repeat save to end Frightened is against Frightened: a feature that gives advantage against it applies.
  it("a repeat save says which condition it ends, so advantage against it applies", async () => {
    const g = combatant("g", { conditions: [{ name: "Frightened", ends: { kind: "save", ability: "wis", dc: 13, at: "end" }, due: { save: true } }] });
    const s = scripted([[2, 12]]);
    const t = table([g], { dice: s.dice, bonus: { g: 1 }, creature: { g: { features: feature("Brave", [{ kind: "d20_mode", test: { roll: "save", against: ["frightened"] }, mode: "advantage" }]) } } });
    const done = await resolveConditionSaveOn(t.ctx, { target: t.get("g"), condition: t.get("g").conditions[0] });
    expect(s.asks[0].mode).toBe("advantage");
    expect(done.summary).toMatchObject({ total: 13, success: true });
  });

  // Bug caught: break free used a hand-written "poisoned or frightened" disadvantage and missed a feature's bonus on the check.
  it("a break-free check takes a feature's bonus and the engine's mode", async () => {
    const held = victim({ conditions: [{ name: "Restrained", source: { id: "wolf", spell: "Black Tentacles" }, breakFree: { abilities: ["str"], dc: 14 } }, { name: "Poisoned" }] });
    const strong = feature("Titan's Grip", [{ kind: "d20_bonus", test: { roll: "check", abilities: ["str"] }, add: [{ kind: "flat", value: 2 }] }]);
    const s = scripted([[9, 5]]);
    const t = table([wolf(), held], { dice: s.dice, creature: { victim: { features: strong } } });
    const done = await resolveBreakFreeOn(t.ctx, { target: t.get("victim"), condition: t.get("victim").conditions[0], ability: "str", bonus: 2 });
    expect(s.asks[0]).toMatchObject({ mode: "disadvantage", modifier: 4 });
    expect(done.summary).toMatchObject({ natural: 5, total: 9, success: false });
  });
});
