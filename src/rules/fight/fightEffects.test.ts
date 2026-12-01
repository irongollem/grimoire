/**
 * What an applied event does to a combatant, through every question the fight asks of it (#911 wave 7). Each test puts the effect on a
 * creature and asks the real rule, never the helper alone, so a surface that forgets to merge the effects fails here.
 */
import { describe, expect, it } from "vitest";
import type { FightEffectOnCombatant, RunCombatant } from "@/types/encounter.types";
import type { PassiveEffect, Sourced } from "@/systems/dnd5e/engine/effects.types";
import { combatantHpMax } from "@/rules/hpMax";
import { saveRollMode } from "@/rules/combat/savingThrow";
import type { StatBlockEntry } from "@/types/statBlock.types";
import { combatantSpeeds } from "./combatantSpeeds";
import { armorClassWithEvents, effectiveConditions, fightEffectExtras, withFightEffects } from "./fightEffects";
import { heldEffectsByMember, heldFightEffects } from "./heldEffects";
import { combatant, pc } from "./fightTestKit";
import { combatantDefenses } from "./resolution/combatantDefenses";
import { d20CreatureOf } from "./resolution/context";
import { resolveAttackOn } from "./resolution/attack";
import { resolveSaveOn } from "./resolution/saves";
import { scripted, table, wolf, bite } from "./resolution/resolutionTestKit";
import { attackedArmorClass } from "./targeting";

const held = (effects: unknown[], id = "gas:0", label = "Poison gas"): FightEffectOnCombatant[] => [{ id, label, shown: true, effects: effects as PassiveEffect[] }];
const saveDis = { kind: "d20_mode", test: { roll: "save" }, mode: "disadvantage" };
const bearer = (effects: unknown[], over: Partial<RunCombatant> = {}) => combatant("bearer", { hp: 40, max_hp: 40, ac: "13", fight_effects: held(effects), ...over });

describe("fightEffectExtras", () => {
  it("sources each effect to its event and drops what does not parse, keeping the rest", () => {
    const extras = fightEffectExtras(bearer([saveDis, { kind: "nonsense" }]));
    expect(extras).toEqual([{ effect: saveDis, source: { kind: "event", id: "gas:0", label: "Poison gas" } }]);
  });

  it("is nothing for a creature the fight did nothing to", () => {
    expect(fightEffectExtras(combatant("a"))).toEqual([]);
  });
});

describe("withFightEffects and effectiveConditions", () => {
  // A creature that holds no effect is the same object back: a fight with no events pays nothing.
  it("returns the creature itself when nothing applies", () => {
    const creature = { conditions: [] };
    expect(withFightEffects(creature, combatant("a"))).toBe(creature);
  });

  it("counts a condition an event imposes, once, and never one a `when` or the other side's effect names", () => {
    const c = bearer([{ kind: "condition", name: "Paralyzed" }, { kind: "condition", name: "Prone", when: { toggle: "x" } }, { kind: "condition", name: "Blinded", side: "against" }], { conditions: [{ name: "Paralyzed" }] });
    expect(effectiveConditions(c).map((x) => x.name)).toEqual(["Paralyzed"]);
    expect(effectiveConditions(bearer([{ kind: "condition", name: "Restrained" }])).map((x) => x.name)).toEqual(["Restrained"]);
  });

  it("takes an imposed condition away again when the effect ends, leaving the stored ones", () => {
    const c = bearer([{ kind: "condition", name: "Restrained" }], { conditions: [{ name: "Poisoned" }] });
    expect(effectiveConditions(c).map((x) => x.name).sort()).toEqual(["Poisoned", "Restrained"]);
    const { fight_effects: _ended, ...ended } = c;
    expect(effectiveConditions(ended).map((x) => x.name)).toEqual(["Poisoned"]);
  });

  // Bug caught: an event's condition with no level (its first) shutting out a higher one from another event.
  it("keeps the higher of two imposed levels, in either order, where none is the first", () => {
    const none = { kind: "condition", name: "Exhaustion" };
    const four = { kind: "condition", name: "Exhaustion", level: 4 };
    expect(effectiveConditions(bearer([none, four]))).toEqual([{ name: "Exhaustion", level: 4 }]);
    expect(effectiveConditions(bearer([four, none]))).toEqual([{ name: "Exhaustion", level: 4 }]);
  });

  it("raises a stored condition to the higher level an event imposes", () => {
    const c = bearer([{ kind: "condition", name: "Exhaustion", level: 3 }], { conditions: [{ name: "Exhaustion", level: 1 }] });
    expect(effectiveConditions(c)).toEqual([{ name: "Exhaustion", level: 3 }]);
  });
});

describe("armorClassWithEvents", () => {
  // AC 13 as it is attacked at, +2 from the event: 15. An event that adds nothing to AC leaves 13.
  it("adds a bonus, lifts to a floor and lets a base compete, and leaves a creature with none alone", () => {
    expect(armorClassWithEvents(13, bearer([{ kind: "ac_bonus", add: [{ kind: "flat", value: 2 }] }]))).toBe(15);
    expect(armorClassWithEvents(13, bearer([{ kind: "ac_floor", value: 18 }]))).toBe(18);
    expect(armorClassWithEvents(13, bearer([{ kind: "ac_base", label: "Stone skin", base: 16, add: [], allows_shield: false }]))).toBe(16);
    expect(armorClassWithEvents(20, bearer([{ kind: "ac_base", label: "Stone skin", base: 16, add: [], allows_shield: false }]))).toBe(20);
    expect(armorClassWithEvents(13, bearer([saveDis]))).toBe(13);
    expect(armorClassWithEvents(13, combatant("a"))).toBe(13);
  });

  it("is what a monster is attacked at, and a character's sheet AC with the event on top", () => {
    const bonus = [{ kind: "ac_bonus", add: [{ kind: "flat", value: 2 }] }];
    expect(attackedArmorClass(bearer(bonus))).toBe(15);
    expect(attackedArmorClass(pc("nessa", { fight_effects: held(bonus) }), { ac: 17, beastAc: null })).toBe(19);
  });
});

describe("the rolls of a creature an event is on", () => {
  // PHB 2014 "Advantage and Disadvantage": the save is rolled twice and the lower kept. The goblin has +0; faces 15 and 4 keep 4.
  it("fails if a monster with disadvantage on saves from an event rolls its save straight", async () => {
    const entry: StatBlockEntry = { name: "Burst", description: "", structured: { kind: "save", source: "manual", save: { ability: "con", dc: 10, fail: [{ dice: "1d6", type: "fire" }], success: "half", conditions: [] } } };
    const s = scripted([[15, 4], [3]]);
    const t = table([wolf(), bearer([saveDis])], { dice: s.dice, bonus: { bearer: 0 } });
    const done = await resolveSaveOn(t.ctx, { attacker: t.get("wolf"), entry, targets: [t.get("bearer")] });
    expect(s.asks[0]).toMatchObject({ rollerId: "bearer", mode: "disadvantage" });
    expect(done.summary.targets[0]).toMatchObject({ natural: 4, success: false });
  });

  // SRD "Paralyzed": automatically fails Strength and Dexterity saves. No die is thrown for the save, though the damage is rolled.
  it("fails if a condition an event imposes does not make a Dexterity save fail by itself", async () => {
    const entry: StatBlockEntry = { name: "Burst", description: "", structured: { kind: "save", source: "manual", save: { ability: "dex", dc: 10, fail: [{ dice: "1d6", type: "fire" }], success: "half", conditions: [] } } };
    const s = scripted([[3]]);
    const t = table([wolf(), bearer([{ kind: "condition", name: "Paralyzed" }])], { dice: s.dice, bonus: { bearer: 5 } });
    const done = await resolveSaveOn(t.ctx, { attacker: t.get("wolf"), entry, targets: [t.get("bearer")] });
    expect(done.summary.targets[0]).toMatchObject({ autoFail: true, success: false, total: null });
    expect(s.asks.filter((a) => !a.isDamage)).toHaveLength(0);
  });

  // SRD "Restrained": attack rolls against the creature have advantage. The creature itself has no condition stored.
  it("fails if a creature an event restrains is attacked without advantage", async () => {
    const s = scripted([[10, 6], [4]]);
    const t = table([wolf(), bearer([{ kind: "condition", name: "Restrained" }])], { dice: s.dice });
    await resolveAttackOn(t.ctx, { attacker: t.get("wolf"), entry: bite("1d6"), target: t.get("bearer"), withinFiveFeet: true });
    expect(s.asks[0]).toMatchObject({ mode: "advantage" });
  });

  // 13 + 2 from the event is 15; a d20 of 11 + 4 = 15 hits it, where against the printed 13 a 9 + 4 would.
  it("fails if the armour class an event raises is not the one an attack rolls against", async () => {
    const s = scripted([[11], [3]]);
    const t = table([wolf(), bearer([{ kind: "ac_bonus", add: [{ kind: "flat", value: 2 }] }])], { dice: s.dice });
    const done = await resolveAttackOn(t.ctx, { attacker: t.get("wolf"), entry: bite("1d6"), target: t.get("bearer"), withinFiveFeet: true });
    expect(done.summary).toMatchObject({ targetAc: 15, hit: true });
  });

  // A character's own rule gives +1 on saves (from its sheet: `creatureFor`); the event gives +2. Each counts once: +3, with two reasons.
  it("fails if a character in the runner has its event effect counted twice, or its own rules dropped", () => {
    const rule: Sourced = { effect: { kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }] }, source: { kind: "rule", id: "r1", label: "Cold: Frozen" } };
    const t = table([wolf(), pc("nessa", { fight_effects: held([{ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 2 }] }]) })], {
      dice: scripted([]).dice,
      creature: { nessa: { rules: [rule] } },
    });
    const answer = saveRollMode({ creature: d20CreatureOf(t.ctx, t.get("nessa")), ability: "con", ruleset: "2014" });
    expect(answer.bonus).toBe(3);
    expect(answer.reasons.map((r) => r.source.id).sort()).toEqual(["gas:0", "r1"]);
  });

  it("fails if hit point maximum ignores an event's addition, or the seeded number changes", () => {
    const c = bearer([{ kind: "hp_max", add: [{ kind: "flat", value: 5 }] }], { max_hp: 40 });
    expect(combatantHpMax(c, "2014")).toBe(45);
    expect(c.max_hp).toBe(40);
    const { fight_effects: _ended, ...ended } = c;
    expect(combatantHpMax(ended, "2014")).toBe(40);
  });

  it("fails if speed ignores an event that stops the creature", () => {
    const sources = { monsters: [{ id: "m", stat_block: { speed: "30 ft." } }], npcs: [], members: [] } as never;
    const free = combatant("a", { monster_id: "m" });
    expect(combatantSpeeds(free, sources, { extras: {}, ruleset: "2014" })?.speeds.walk).toBe(30);
    const stopped = combatant("a", { monster_id: "m", fight_effects: held([{ kind: "speed", mode: "all", op: "cap", value: [{ kind: "flat", value: 0 }] }]) });
    expect(combatantSpeeds(stopped, sources, { extras: {}, ruleset: "2014" })?.speeds.walk).toBe(0);
  });

  it("fails if a defense an event grants is not one the creature resists with", () => {
    const t = table([bearer([{ kind: "defense", level: "resistance", damage_types: ["fire"] }])], { dice: scripted([]).dice });
    const defenses = combatantDefenses(t.ctx, t.get("bearer"), { monsters: [], npcs: [], companions: [], form: () => null });
    expect(defenses.resistances.flatMap((d) => d.types)).toEqual(["fire"]);
  });

});

describe("what a fight shows of the effects on it", () => {
  it("lists each applied event once, with everyone carrying it", () => {
    const list = heldFightEffects([bearer([saveDis]), combatant("b", { name: "Goblin", fight_effects: held([saveDis]) }), combatant("c")]);
    expect(list).toEqual([{ id: "gas:0", label: "Poison gas", names: ["bearer", "Goblin"] }]);
  });

  // The projection gives the rules only for a character the caller plays; a name alone (no `effects`) is someone else's.
  it("keeps only the characters' effects that came with their rules", () => {
    const byMember = heldEffectsByMember([
      { party_member_id: "pm-1", fight_effects: [{ id: "a", label: "Gas", effects: [saveDis] }, { id: "b", label: "Others'" }] },
      { party_member_id: "pm-2", fight_effects: [{ id: "a", label: null, effects: [] }] },
      { fight_effects: [{ id: "a", label: "Gas", effects: [saveDis] }] },
    ]);
    expect(Object.keys(byMember).sort()).toEqual(["pm-1", "pm-2"]);
    expect(byMember["pm-1"]).toEqual([{ id: "a", label: "Gas", shown: true, effects: [saveDis] }]);
    expect(byMember["pm-2"][0]).toMatchObject({ shown: false });
  });
});
