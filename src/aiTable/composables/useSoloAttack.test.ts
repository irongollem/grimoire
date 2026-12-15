import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { PcAttackRow } from "@/types/pcAttack.types";
import type { RunCombatant } from "@/types/encounter.types";
import { useSoloAttack } from "./useSoloAttack";
import type { D20Extras } from "@/rules/d20";
import type { WeaponDiceRules } from "@/rules/features/resolve";
import { NO_WEAPON_BONUSES } from "@/rules/items/weaponMagic";
import type { Monster } from "@/types/monster.types";
import { damageDicePlan } from "@/rules/fight/pcAttacks/entry";
import { effectiveMode, facesToRoll } from "@/aiTable/lib/tableRoll";

const AC = 17;
const HP = 43;

function combatant(id: string, extra: Partial<RunCombatant> = {}): RunCombatant {
  return {
    instance_id: id, type: "monster", name: id, faction_id: "f", initiative: 10, hp: HP, max_hp: 50, ac: String(AC),
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, ...extra,
  };
}

const sword = {
  key: "melee:1", name: "Longsword", kind: "melee", attackBonus: 5, damageDice: "1d8+3", damageFixed: null, modifier: 3,
  damageType: "slashing", magic: NO_WEAPON_BONUSES, baseDice: "1d8", shape: null, description: "", ammoTag: null, weaponInvId: "inv",
} as PcAttackRow;

function setup(extras: D20Extras | null = {}, weaponDice?: WeaponDiceRules) {
  setActivePinia(createPinia());
  const store = useEncounterRunStore();
  store.combatants = [combatant("mira", { type: "player", name: "Mira", faction_id: "p", ac: "15", hp: 30 }), combatant("orc", { name: "Orc" })];
  const attack = useSoloAttack({ attackerId: () => "mira", ruleset: () => "2024", extras: () => extras, ...(weaponDice === undefined ? {} : { weaponDice: () => weaponDice }) });
  const orc = () => store.combatants.find((c) => c.instance_id === "orc");
  const mira = () => store.combatants.find((c) => c.instance_id === "mira");
  async function toHit(faces: number[], atTable = false, row: PcAttackRow = sword) {
    attack.aim(row);
    attack.pickTarget("orc");
    return attack.rollToHit({ faces, atTable, mode: "normal" });
  }
  return { store, attack, orc, mira, toHit };
}

vi.mock("@/composables/encounters/useFlanking", async () => (await import("@/test/optionalRulesFake")).flankingFake());
describe("useSoloAttack roll to hit", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("hits when the total equals the armour class and misses one under", async () => {
    // SRD 5.1 "Attack Rolls": a hit if the total equals or exceeds the target's AC (17). Bug caught: > instead of >=, or an off-by-one.
    const a = setup();
    await a.toHit([12]);
    expect(a.attack.state.value.step).toBe("damage");
    const b = setup();
    await b.toHit([11]);
    expect(b.attack.state.value.step).toBe("idle");
  });

  it("rolls against a foe's armour class with its Shield of Faith on it, once", async () => {
    // PHB "Shield of Faith": +2 to AC. Bug caught: a foe's boon ignored (a hit on 17 that should miss), or counted twice.
    const hit = setup();
    hit.orc()!.conditions = [{ name: "Shield of Faith", grants: { ac: 2 } }];
    await hit.toHit([14]);
    expect(hit.attack.state.value.step).toBe("damage");
    const miss = setup();
    miss.orc()!.conditions = [{ name: "Shield of Faith", grants: { ac: 2 } }];
    await miss.toHit([13]);
    expect(miss.attack.state.value.step).toBe("idle");
  });

  it("hits on a natural 20 whatever the armour class and misses on a natural 1 whatever the bonus", async () => {
    // SRD 5.1 "Attack Rolls": a 20 always hits, a 1 always misses. Bug caught: the bonus rescuing a 1, or AC 30 stopping a 20.
    const a = setup();
    a.orc()!.ac = "30";
    await a.toHit([20]);
    expect(a.attack.state.value).toMatchObject({ step: "damage", critical: true });
    const b = setup();
    b.orc()!.ac = "5";
    await b.toHit([1], false, { ...sword, attackBonus: 25 });
    expect(b.attack.state.value.step).toBe("idle");
    expect(b.orc()?.hp).toBe(HP);
  });

  it("a miss takes no hit points and still spends the Action", async () => {
    // Bug caught: the Action left unspent after a miss, letting the player attack again, or damage applied anyway.
    const a = setup();
    const lines = await a.toHit([3]);
    expect(a.orc()?.hp).toBe(HP);
    expect(a.mira()?.action_used).toBe(true);
    expect(lines[0]).toMatchObject({ kind: "roll", label: "Longsword against Orc: a miss" });
  });

  it("fails if the player's d20 face is read again as a Blessed character's d4", async () => {
    // PHB "Bless": a d4 added after the d20. The player gave the d20 only, so the app rolls the d4: 11 + 5 + (1 to 4) is 17 to 20,
    // a miss against AC 25 whatever it rolls. Bug caught: the face 11 answering the d4 ask too, 11 + 5 + 11 = 27, a hit.
    const a = setup();
    a.mira()!.conditions = [{ name: "Bless", grants: { attack: "1d4", save: "1d4" } }];
    a.orc()!.ac = "25";
    await a.toHit([11], true);
    expect(a.attack.state.value.step).toBe("idle");
  });

  it("marks a typed roll as rolled at the table", async () => {
    // Bug caught: the atTable flag lost on the way to the story.
    const a = setup();
    const lines = await a.toHit([14], true);
    expect(lines[0]).toMatchObject({ detail: "d20 (14) + 5 · rolled at the table" });
  });

  it("keeps the better of two faces with advantage", async () => {
    // PHB 2014 "Advantage and Disadvantage". Bug caught: the first face used, so 3 (miss) beats the 15 (hit).
    const a = setup();
    a.attack.aim(sword);
    a.attack.pickTarget("orc");
    await a.attack.rollToHit({ faces: [3, 15], atTable: false, mode: "advantage" });
    expect(a.attack.state.value.step).toBe("damage");
  });

  it("never puts the armour class or the hit points in the state or in the lines", async () => {
    // The player must not learn the target's AC (17) or hit points (43). Bug caught: a line or the state carrying either.
    const a = setup();
    const missLines = await a.toHit([8]);
    const b = setup();
    const hitLines = await b.toHit([14]);
    const damageLines = await b.attack.rollDamage({ faces: [6], atTable: false });
    for (const text of [JSON.stringify(missLines), JSON.stringify(hitLines), JSON.stringify(damageLines), JSON.stringify(b.attack.state.value)]) {
      expect(text).not.toMatch(/\b17\b/);
      expect(text).not.toMatch(/\b43\b/);
    }
  });
});

describe("useSoloAttack damage", () => {
  it("takes the rolled damage off the target and spends the Action", async () => {
    // 1d8 face 4 + 3 = 7 slashing; 43 - 7 = 36. Bug caught: the modifier left out, or the Action left unspent.
    const a = setup();
    await a.toHit([14]);
    const lines = await a.attack.rollDamage({ faces: [4], atTable: true });
    expect(a.orc()?.hp).toBe(36);
    expect(a.mira()?.action_used).toBe(true);
    // The line carries the dice as they fell and what was added, as typed at the table.
    expect(lines).toEqual([{ kind: "roll", die: 7, label: "Mira deals 7 slashing", detail: "1d8 (4) + 3 · rolled at the table", critical: false }]);
    expect(a.attack.state.value.step).toBe("idle");
  });

  it("doubles the dice of a critical hit and not the modifier", async () => {
    // SRD 5.1 "Critical Hits": roll the damage dice twice. 2d8 faces 4 and 5 = 9, + 3 = 12; 43 - 12 = 31. Bug caught: 2 x (1d8+3) = 14 or dice not doubled.
    const a = setup();
    await a.toHit([20]);
    await a.attack.rollDamage({ faces: [4, 5], atTable: false });
    expect(a.orc()?.hp).toBe(31);
  });

  it("refuses typed dice that do not match the damage, and stays on the damage step", async () => {
    // Bug caught: a missing or oversized die accepted, damage applied wrongly, and the attack lost.
    const a = setup();
    await a.toHit([14]);
    await expect(a.attack.rollDamage({ faces: [9], atTable: false })).rejects.toThrow();
    await expect(a.attack.rollDamage({ faces: [4, 4], atTable: false })).rejects.toThrow();
    expect(a.attack.state.value.step).toBe("damage");
    expect(a.orc()?.hp).toBe(HP);
  });

  it("rolls the dice itself when asked to", async () => {
    // Bug caught: the "roll for me" answer dealing no damage. At least 1 + 3 and at most 8 + 3 off 43.
    const a = setup();
    await a.toHit([14]);
    await a.attack.rollDamage({ roll: true });
    const hp = a.orc()?.hp ?? 0;
    expect(hp).toBeGreaterThanOrEqual(HP - 11);
    expect(hp).toBeLessThanOrEqual(HP - 4);
  });

  describe("under Great Weapon Fighting (#1377)", () => {
    const rerolls: WeaponDiceRules = { weapon: { rerollUpTo: 2, treatBelowAs: null }, all: { rerollUpTo: null, treatBelowAs: null } };
    const floors: WeaponDiceRules = { weapon: { rerollUpTo: null, treatBelowAs: 3 }, all: { rerollUpTo: null, treatBelowAs: null } };

    // Bug caught: the player's own damage ignored the style, while allies and the sheet applied it.
    it("rerolls a low die of the weapon when the app rolls it", async () => {
      const a = setup({}, rerolls);
      await a.toHit([14]);
      // The d8 shows a 1, and the reroll a 6.
      const random = vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(5 / 8);
      await a.attack.rollDamage({ roll: true });
      random.mockRestore();
      expect(a.orc()?.hp).toBe(HP - (6 + 3));
    });

    // Bug caught: the floor of the 2024 style left off dice the player typed.
    it("counts a low die up to the floor, typed or rolled", async () => {
      const a = setup({}, floors);
      await a.toHit([14]);
      await a.attack.rollDamage({ faces: [1], atTable: true });
      expect(a.orc()?.hp).toBe(HP - (3 + 3));
    });

    // Bug caught: the board's note to reroll by hand missing, because the rules were not said for the hit that waits.
    it("says which rules the waiting hit's dice are under, and none when no hit waits", async () => {
      const a = setup({}, rerolls);
      expect(a.attack.damageDiceRules.value).toBeNull();
      await a.toHit([14]);
      expect(a.attack.damageDiceRules.value).toEqual(rerolls);
    });

    // Bug caught: the app threw a die again for a player who had thrown it at the table.
    it("leaves a die thrown at the table as it fell, for the player to reroll by hand", async () => {
      const a = setup({}, rerolls);
      await a.toHit([14]);
      await a.attack.rollDamage({ faces: [1], atTable: true });
      expect(a.orc()?.hp).toBe(HP - (1 + 3));
    });
  });

  it("does nothing when there is no hit waiting for damage", async () => {
    // Bug caught: damage applied with no attack in progress.
    const a = setup();
    expect(await a.attack.rollDamage({ roll: true })).toEqual([]);
    expect(a.orc()?.hp).toBe(HP);
  });
});

describe("useSoloAttack: a weapon's magic (#1359)", () => {
  const flaming = { ...sword, magic: { ...NO_WEAPON_BONUSES, magical: true, extra: [{ label: "Flames", dice: "1d6", type: "fire" as const, choice: true as const }] } };
  const slayer = { ...sword, magic: { ...NO_WEAPON_BONUSES, magical: true, extra: [{ label: "Dragon Slayer", dice: "1d6", against: ["dragon"] }] } };
  const vicious = { ...sword, magic: { ...NO_WEAPON_BONUSES, extra: [{ label: "Vicious", dice: "2d6", on: "natural_20" as const }] } };
  const dragon = { id: "m-dragon", monster_type: "dragon" } as unknown as Monster;

  // Bug caught: the board asking for the dice of the weapon's own damage only, so the extra die the engine then rolls had no face to take.
  it("asks for the dice of the extra a hit on a dragon adds, and not on another creature", async () => {
    const a = setup();
    a.store.availableMonsters = [dragon];
    a.orc()!.monster_id = "m-dragon";
    await a.toHit([14], false, slayer);
    const state = a.attack.state.value;
    expect(state.step === "damage" && damageDicePlan(state.parts, state.critical)).toEqual([8, 6]);
    await a.attack.rollDamage({ faces: [4, 5], atTable: true });
    expect(a.orc()?.hp).toBe(HP - 12);
    const b = setup();
    await b.toHit([14], false, slayer);
    const other = b.attack.state.value;
    expect(other.step === "damage" && damageDicePlan(other.parts, other.critical)).toEqual([8]);
  });

  // Bug caught: a natural 20 extra (Vicious) added to a 19 that is critical by a wider range, or left out of a real 20 (its dice doubled with the critical).
  it("adds a natural 20 extra only when the d20 fell on 20, with its dice doubled", async () => {
    const a = setup();
    await a.toHit([20], false, vicious);
    const state = a.attack.state.value;
    expect(state.step === "damage" && damageDicePlan(state.parts, state.critical)).toEqual([8, 8, 6, 6, 6, 6]);
    const b = setup();
    await b.toHit([14], false, vicious);
    const plain = b.attack.state.value;
    expect(plain.step === "damage" && damageDicePlan(plain.parts, plain.critical)).toEqual([8]);
  });

  // Bug caught: a choice extra (a command word) added by itself, or ticked but not rolled.
  it("offers a choice extra, and rolls it only when the player ticked it", async () => {
    const a = setup();
    await a.toHit([14], false, flaming);
    const state = a.attack.state.value;
    expect(state.step === "damage" && state.choices.map((c) => c.label)).toEqual(["Flames"]);
    expect(state.step === "damage" && state.parts).toHaveLength(1);
    const chosen = state.step === "damage" ? state.choices.map((c) => c.part) : [];
    await a.attack.rollDamage({ faces: [4, 3], atTable: true }, chosen);
    expect(a.orc()?.hp).toBe(HP - 10);
    const b = setup();
    await b.toHit([14], false, flaming);
    await b.attack.rollDamage({ faces: [4], atTable: true });
    expect(b.orc()?.hp).toBe(HP - 7);
  });

  // PHB 2014 ch. 9 "Damage Resistance": a magical weapon's damage is not stopped by "nonmagical" resistance. Bug caught: solo applyDamage never told the weapon is magical.
  it("deals a magical weapon's damage in full to a creature resistant to nonmagical attacks", async () => {
    const resist = { id: "m-ghost", stat_block: { defenses: { resistances: [{ types: ["slashing"], unless: ["magical"] }], immunities: [], vulnerabilities: [], condition_immunities: [] } } } as unknown as Monster;
    const plain = setup();
    plain.store.availableMonsters = [resist];
    plain.orc()!.monster_id = "m-ghost";
    await plain.toHit([14]);
    await plain.attack.rollDamage({ faces: [4], atTable: true });
    expect(plain.orc()?.hp).toBe(HP - 3); // positive control: 7 halved, rounded down
    const magic = setup();
    magic.store.availableMonsters = [resist];
    magic.orc()!.monster_id = "m-ghost";
    await magic.toHit([14], false, { ...sword, magic: { ...NO_WEAPON_BONUSES, magical: true } });
    await magic.attack.rollDamage({ faces: [4], atTable: true });
    expect(magic.orc()?.hp).toBe(HP - 7);
  });
});

describe("useSoloAttack aiming", () => {
  it("cannot target oneself and can be cancelled", () => {
    // Bug caught: a character swinging at themself, or a cancelled attack still armed.
    const a = setup();
    a.attack.aim(sword);
    expect(() => a.attack.pickTarget("mira")).toThrow();
    expect(a.attack.state.value.step).toBe("aiming");
    a.attack.cancel();
    expect(a.attack.state.value.step).toBe("idle");
  });
});

describe("useSoloAttack: an opportunity attack", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // PHB 2014 "Opportunity Attacks": the strike is made with the Reaction. Bug caught: the strike spending the
  // character's Action, so an opportunity attack on a foe's turn costs them their own next attack.
  it("is paid with the Reaction and leaves the Action alone", async () => {
    const t = setup();
    t.attack.strike(sword, "orc");
    expect(t.attack.state.value.step).toBe("to_hit");
    await t.attack.rollToHit({ faces: [2], atTable: false, mode: "normal" });
    expect(t.mira()?.reactionUsed).toBe(true);
    expect(t.mira()?.action_used).not.toBe(true);
  });

  // Bug caught: the Reaction's payment sticking, so the next ordinary attack is charged to the Reaction too.
  it("an ordinary attack afterwards is paid with the Action again", async () => {
    const t = setup();
    t.attack.strike(sword, "orc");
    await t.attack.rollToHit({ faces: [2], atTable: false, mode: "normal" });
    await t.toHit([2]);
    expect(t.mira()?.action_used).toBe(true);
  });

  // PHB 2014 "Unseen Attackers and Targets": attacking gives a hider's place away, hit or miss.
  it("an attack ends the attacker's Hidden condition even on a miss", async () => {
    const t = setup();
    t.store.applyCondition("mira", { name: "Hidden" });
    await t.toHit([2]);
    expect(t.mira()?.conditions.some((c) => c.name === "Hidden")).toBe(false);
  });
});

describe("useSoloAttack: ranged attacks", () => {
  const bow = {
    key: "bow", name: "Longbow", kind: "ranged", attackBonus: 5, damageDice: "1d8+3", damageFixed: null, modifier: 3,
    damageType: "piercing", magic: NO_WEAPON_BONUSES, baseDice: "1d8", shape: null, description: "", ammoTag: null, weaponInvId: "inv", range: { normal: 150, long: 600 },
  } as PcAttackRow;

  /** The archer stands at the origin, the orc 50 feet off; a second foe may stand next to the archer. */
  function archers(extra: { guard?: boolean; farFeet?: number } = {}) {
    const t = setup();
    t.mira()!.position = { x: 0, y: 0 };
    t.orc()!.position = { x: (extra.farFeet ?? 50) / 5, y: 0 };
    if (extra.guard) t.store.combatants.push(combatant("guard", { name: "Guard", position: { x: 1, y: 0 } }));
    return t;
  }

  it("rolls with disadvantage when a foe stands within 5 feet of the archer", async () => {
    // PHB 2014 ch. 9 "Ranged Attacks in Close Combat". Bug caught: the browser's own roll ignoring the foe beside the
    // archer, so the first face (18, a hit) counted instead of the lower one (3, a miss).
    const t = archers({ guard: true });
    await t.toHit([18, 3], false, bow);
    expect(t.attack.state.value.step).toBe("idle");
  });

  it("does not take disadvantage when the foe beside the archer cannot act", async () => {
    // PHB 2014 ch. 9: only a creature that is not incapacitated counts. Bug caught: any adjacent foe counting.
    const t = archers({ guard: true });
    t.store.combatants.find((c) => c.instance_id === "guard")!.conditions = [{ name: "Unconscious" }];
    await t.toHit([18, 3], false, bow);
    expect(t.attack.state.value.step).toBe("damage");
  });

  it("rolls with disadvantage beyond the weapon's normal range", async () => {
    // PHB 2014 ch. 9 "Long Range": 150 ft normal, 600 ft long; the orc is 200 ft off. Bug caught: long range never applied.
    const t = archers({ farFeet: 200 });
    await t.toHit([18, 3], false, bow);
    expect(t.attack.state.value.step).toBe("idle");
  });

  it("keeps a straight roll inside the normal range with nobody beside the archer", async () => {
    // Bug caught: disadvantage applied to every ranged attack.
    const t = archers();
    await t.toHit([18, 3], false, bow);
    expect(t.attack.state.value.step).toBe("damage");
  });

  it("claims no long range for a weapon that names no range", async () => {
    // A row with no range data cannot be judged. Bug caught: a missing range read as 0 feet, so everything was long range.
    const t = archers({ farFeet: 200 });
    await t.toHit([18, 3], false, { ...bow, range: null } as PcAttackRow);
    expect(t.attack.state.value.step).toBe("damage");
  });

  it("applies nothing when either creature has no place on the map", async () => {
    // Nothing is measured, so nothing is claimed. Bug caught: an unplaced creature counted as standing at the origin.
    const t = archers({ guard: true });
    t.orc()!.position = undefined;
    await t.toHit([18, 3], false, bow);
    expect(t.attack.state.value.step).toBe("damage");
  });

  it("says why before the dice are thrown", () => {
    // Bug caught: the player is rolled a disadvantage they were never shown.
    const t = archers({ guard: true });
    t.attack.aim(bow);
    t.attack.pickTarget("orc");
    expect(t.attack.toHitCard.value).toMatchObject({ modes: ["disadvantage"], reasons: ["Disadvantage: Ranged attack with an enemy within 5 ft"] });
    const far = archers({ farFeet: 200 });
    far.attack.aim(bow);
    far.attack.pickTarget("orc");
    expect(far.attack.toHitCard.value).toMatchObject({ modes: ["disadvantage"], reasons: ["Disadvantage: Long range"] });
  });

  it("never adds ranged disadvantage to a melee weapon", async () => {
    // Bug caught: the facts passed for a sword, so a swordsman with a foe beside them rolled twice for nothing.
    const t = archers({ guard: true });
    t.orc()!.position = { x: 1, y: 1 };
    await t.toHit([18, 3], false, sword);
    expect(t.attack.state.value.step).toBe("damage");
  });
});

describe("useSoloAttack: the card and the engine decide from the same sources", () => {
  beforeEach(() => setActivePinia(createPinia()));
  const bow = {
    key: "bow", name: "Longbow", kind: "ranged", attackBonus: 5, damageDice: "1d8+3", damageFixed: null, modifier: 3,
    damageType: "piercing", magic: NO_WEAPON_BONUSES, baseDice: "1d8", shape: null, description: "", ammoTag: null, weaponInvId: "inv", range: { normal: 150, long: 600 },
  } as PcAttackRow;

  function far() {
    const t = setup();
    t.mira()!.position = { x: 0, y: 0 };
    t.orc()!.position = { x: 40, y: 0 };
    return t;
  }

  // Bug caught: the card folding the player's advantage into long range's disadvantage and handing the engine the
  // combined mode, which it then composed with long range again: a straight roll on the card, disadvantage in the engine.
  // Chosen advantage plus long range is straight in both: one face on the card, and the engine keeps the first face.
  it("makes chosen advantage plus long range one face and a straight roll in the engine too", async () => {
    const t = far();
    t.attack.aim(bow);
    t.attack.pickTarget("orc");
    const card = t.attack.toHitCard.value!;
    expect(card.modes).toEqual(["disadvantage"]);
    const mode = effectiveMode("advantage", card.modes);
    expect(mode).toBe("normal");
    expect(facesToRoll(mode)).toBe(1);
    // The engine is handed the pick alone: advantage and long range cancel, so the first face (18, a hit) counts. Handed
    // the combined mode it would have rolled disadvantage and kept the lower 3.
    await t.attack.rollToHit({ faces: [18, 3], atTable: false, mode: "advantage" });
    expect(t.attack.state.value.step).toBe("damage");
  });

  // Prone (PHB 2014 "Prone"): advantage against a Prone target within 5 feet. The foe's condition is a source the card names.
  // Bug caught: the card not knowing the target's conditions, so it counts one face where the engine needs two.
  it("lists a Prone target's advantage and cancels it against the player's disadvantage in both", async () => {
    const t = setup();
    t.orc()!.conditions = [{ name: "Prone" } as never];
    t.attack.aim(sword);
    t.attack.pickTarget("orc");
    const card = t.attack.toHitCard.value!;
    expect(card.modes).toEqual(["advantage"]);
    expect(card.reasons[0]).toContain("Prone");
    expect(effectiveMode("disadvantage", card.modes)).toBe("normal");
    await t.attack.rollToHit({ faces: [18, 3], atTable: false, mode: "disadvantage" });
    expect(t.attack.state.value.step).toBe("damage");
  });

  // Bug caught: an effect that scales with level adding nothing because the character's level never reached the attack.
  it("scales an attacker's effect with its level, on the card and in the total", async () => {
    const grows = { feature: { id: "g", name: "Battle Lore" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "attack" }, add: [{ kind: "level", of: "character" }] }] as PassiveEffect[] } };
    const at = async (level: number) => {
      const t = setup({ features: [grows], level });
      t.attack.aim(sword);
      t.attack.pickTarget("orc");
      const bonus = t.attack.toHitCard.value!.bonus;
      await t.attack.rollToHit({ faces: [8], atTable: false, mode: "normal" });
      return { bonus, hit: t.attack.state.value.step === "damage" };
    };
    expect(await at(5)).toEqual({ bonus: 10, hit: true });
    expect(await at(1)).toEqual({ bonus: 6, hit: false });
  });

  it("has no card until the character's features have loaded", () => {
    const t = setup(null);
    t.attack.aim(sword);
    t.attack.pickTarget("orc");
    expect(t.attack.toHitCard.value).toBeNull();
  });

  // A typed-in attack is whatever the player wrote down (a weapon, a cantrip): it states nothing of what it is made with, so a spell effect is offered.
  const typedIn = { ...sword, key: "custom", kind: "custom", customDamage: "1d8", customDamageType: null } as unknown as PcAttackRow;
  const spellAdvantage = { feature: { id: "ar", name: "Arcane Eye" }, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "attack", with: "spell" }, mode: "advantage" }] as PassiveEffect[] } };
  const spellBonus = { feature: { id: "sb", name: "Spell Focus" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "attack", with: "spell" }, add: [{ kind: "flat", value: 3 }] }] as PassiveEffect[] } };

  // "Apply when known, offer otherwise": the attack does not say what it is made with, so a spell effect is offered.
  // Bug caught: a ticked advantage offer that never reaches the engine, so the card rolls two dice and the engine keeps the first.
  it("offers an advantage, takes two faces when it is ticked, and the engine keeps the higher; unticked it is one face", async () => {
    const ticked = setup({ features: [spellAdvantage], level: 1 });
    ticked.attack.aim(typedIn);
    ticked.attack.pickTarget("orc");
    const offer = ticked.attack.toHitCard.value!.offers[0];
    expect(ticked.attack.toHitCard.value!.modes).toEqual([]);
    expect(offer).toMatchObject({ mode: "advantage" });
    expect(facesToRoll(effectiveMode("normal", []))).toBe(1);
    expect(facesToRoll(effectiveMode("normal", ["advantage"]))).toBe(2);
    await ticked.attack.rollToHit({ faces: [3, 18], atTable: false, mode: "normal", accepted: [offer.id] });
    expect(ticked.attack.state.value.step).toBe("damage");

    const plain = setup({ features: [spellAdvantage], level: 1 });
    plain.attack.aim(typedIn);
    plain.attack.pickTarget("orc");
    await plain.attack.rollToHit({ faces: [3], atTable: false, mode: "normal" });
    expect(plain.attack.state.value.step).toBe("idle");
  });

  // Bug caught: an accepted flat bonus added by the card as well as by the engine, so the line reads + 11 for a +8 attack.
  it("applies a ticked flat bonus once, in the engine", async () => {
    const t = setup({ features: [spellBonus], level: 1 });
    t.attack.aim(typedIn);
    t.attack.pickTarget("orc");
    expect(t.attack.toHitCard.value!.bonus).toBe(5);
    const offer = t.attack.toHitCard.value!.offers[0];
    const lines = await t.attack.rollToHit({ faces: [8], atTable: false, mode: "normal", accepted: [offer.id] });
    expect(lines[0]).toMatchObject({ detail: "d20 (8) + 8" });
  });

  // Bug caught: a tick for an offer that is not there any more applied anyway, or throwing.
  it("drops a tick it cannot map back to an offer", async () => {
    const t = setup({ features: [spellBonus], level: 1 });
    t.attack.aim(typedIn);
    t.attack.pickTarget("orc");
    const lines = await t.attack.rollToHit({ faces: [8], atTable: false, mode: "normal", accepted: ["nothing:there"] });
    expect(lines[0]).toMatchObject({ detail: "d20 (8) + 5" });
  });
});

describe("useSoloAttack: Archery", () => {
  // SRD 5.1 Archery: +2 to attack rolls with ranged weapons. The orc's AC is 17: a bow at +5 needs a 12; with Archery's +2, a 10.
  // Bug caught: the solo board's roll never stating the weapon's kind, so the style was only offered (a 10 missed); or applied to a thrown dagger (a melee weapon delivered at range).
  const shapeOf = (ranged: boolean) => ({ kind: "weapon", melee: !ranged, ranged, finesse: false, usesStrength: true, hands: 1, otherWeapon: false }) as PcAttackRow["shape"];
  const bow = { key: "bow", name: "Longbow", kind: "ranged", attackBonus: 5, damageDice: "1d8+3", damageFixed: null, modifier: 3, damageType: "piercing", magic: NO_WEAPON_BONUSES, baseDice: "1d8", shape: shapeOf(true), description: "", ammoTag: null, weaponInvId: "inv", range: { normal: 150, long: 600 } } as PcAttackRow;
  const dagger = { ...bow, key: "inv", name: "Dagger", kind: "thrown", baseDice: "1d4", damageDice: "1d4+3", shape: shapeOf(false), range: { normal: 20, long: 60 } } as PcAttackRow;
  const archery: D20Extras = { features: [{ feature: { id: "archery", name: "Archery" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "attack", weapon: "ranged", with: "weapon" }, add: [{ kind: "flat", value: 2 }] }] } }] };
  const at = (row: PcAttackRow) => {
    const t = setup(archery);
    t.mira()!.position = { x: 0, y: 0 };
    t.orc()!.position = { x: 6, y: 0 };
    return t.toHit([10], false, row).then(() => t.attack.state.value.step);
  };

  it("hits with a bow on a 10 and misses with a thrown dagger on the same roll", async () => {
    expect(await at(bow)).toBe("damage");
    expect(await at(dagger)).toBe("idle");
  });

  // Bug caught: the card showing the bow without Archery's +2 while the engine rolls it with (the card and the roll decide from the same sources).
  it("shows Archery on the card for a bow and not for a thrown dagger", () => {
    const card = (row: PcAttackRow) => {
      const t = setup(archery);
      t.mira()!.position = { x: 0, y: 0 };
      t.orc()!.position = { x: 6, y: 0 };
      t.attack.aim(row);
      t.attack.pickTarget("orc");
      return t.attack.toHitCard.value!.bonus;
    };
    expect(card(bow)).toBe(7);
    expect(card(dagger)).toBe(5);
  });
});

describe("useSoloAttack with a DM's ruling for the next roll", () => {
  const ruling: D20Extras = { rules: [{ effect: { kind: "d20_mode", test: { roll: "attack" }, mode: "disadvantage" } as PassiveEffect, source: { kind: "dm", id: "r1", label: "DM's ruling", once: { member: "mira", effect: "r1" } } }] };

  // Bug caught: the ruling left in the engine's composition after the card lost its claim, so the engine keeps the lower die the card never had to throw.
  it("scores a to-hit without a ruling the card did not win", async () => {
    const t = setup(ruling);
    t.attack.aim(sword);
    t.attack.pickTarget("orc");
    expect(t.attack.toHitCard.value!.oneShots.map((o) => o.claim.effect)).toEqual(["r1"]);
    expect(t.attack.toHitCard.value!.modes).toEqual([]);
    await t.attack.rollToHit({ faces: [18, 3], atTable: false, mode: "normal", won: [] });
    expect(t.attack.state.value.step).toBe("damage");
  });

  // Bug caught: a won ruling dropped from the engine's composition, so the two dice the card threw are scored as a straight roll.
  it("scores a to-hit with the ruling the card won, keeping the lower die", async () => {
    const t = setup(ruling);
    t.attack.aim(sword);
    t.attack.pickTarget("orc");
    await t.attack.rollToHit({ faces: [18, 3], atTable: false, mode: "normal", won: ["r1"] });
    expect(t.attack.state.value.step).toBe("idle");
  });
});
