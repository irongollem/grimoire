import { describe, expect, it } from "vitest";
import { madeUpStatBlock, monsterBehind, typicalForCr, draftFromMonster } from "./madeUpCreature.ts";
import { combatant } from "./fightTestKit.ts";
import { combatantSpeeds } from "./combatantSpeeds.ts";

describe("made-up creatures (#1437)", () => {
  // Bug: the prose and the structure drifting apart, so the DM reads one attack and the runner rolls another (or none).
  it("writes the attack so that it is read back with the same bonus, dice and type", () => {
    const draft = typicalForCr("2");
    const [entry] = madeUpStatBlock({ name: "Cutthroat", ...draft }).actions ?? [];
    expect(entry.description).toBe("Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 12 (2d8+3) slashing damage.");
    expect(entry.structured).toMatchObject({ kind: "attack", attack: { delivery: "melee", bonus: 4, hit: [{ dice: "2d8+3", type: "slashing" }] } });
  });

  // Bug: a negative bonus or flat damage written in a form the parser drops, leaving no roll button.
  it("keeps a negative to-hit and flat damage rollable", () => {
    const block = madeUpStatBlock({ name: "Runt", cr: "0", ac: 10, hp: 1, attack: { name: "Nip", toHit: -1, damage: "1", damageType: "piercing" } });
    expect(block.actions?.[0].structured).toMatchObject({ kind: "attack", attack: { bonus: -1, hit: [{ dice: "1", type: "piercing" }] } });
  });

  // Bug: a copy taking the trait-like save or the average of the hit dice wrong.
  it("copies a monster's first damaging attack and its average hit points", () => {
    const block = madeUpStatBlock({ name: "x", cr: "3", ac: 15, hp: 1, attack: { name: "Claw", toHit: 5, damage: "2d6+3", damageType: "cold" } });
    const draft = draftFromMonster({ name: "Ghast", stat_block: { ...block, hit_points: "8d8" } });
    expect(draft).toEqual({ name: "Ghast", cr: "3", ac: 15, hp: 36, attack: { name: "Claw", toHit: 5, damage: "2d6+3", damageType: "cold" } });
  });

  // Bug: a made-up creature having no sheet to show, or a bestiary id that is gone being papered over by an inline block.
  it("finds the monster behind a combatant only where there is one", () => {
    const block = madeUpStatBlock({ name: "x", ...typicalForCr("1") });
    expect(monsterBehind(combatant("thug", { stat_block: block }), [])?.stat_block).toBe(block);
    expect(monsterBehind(combatant("gone", { monster_id: "missing", stat_block: block }), [])).toBeNull();
    expect(monsterBehind(combatant("plain"), [])).toBeNull();
  });

  // Bug: a made-up creature's turn reads "Speed unknown", with no move bar.
  it("moves at the speed its block prints", () => {
    const thug = combatant("thug", { stat_block: madeUpStatBlock({ name: "Thug", ...typicalForCr("1") }) });
    expect(combatantSpeeds(thug, { monsters: [], npcs: [], members: [] }, { extras: {}, ruleset: "2014" })?.speeds.walk).toBe(30);
  });
});
