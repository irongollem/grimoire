/**
 * A player character's armour class and save bonus as the server works them out for a fight. Every expected number
 * comes from the rule in the comment above it. PHB 2014 means the 2014 Player's Handbook.
 */
import { describe, expect, it } from "vitest";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { WildshapeState } from "@/types/encounter.types";
import { saveRollMode } from "@/rules/combat/savingThrow";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { SaveAbility } from "@/types/statBlock.types";
import { BARBARIAN_UNARMORED_DEFENSE_EFFECT } from "@/rules/features/catalogue/passives";
import { grantedOf, sheetsOf } from "../../test/playerSheets";
import { scoreGear } from "../../test/wornScoreGear";
import { NO_CASTING, playerAbilityModifier, playerArmorClass, playerD20Extras, playerHpMax, playerSaveBonus, playerSkillCheck, type PlayerSheetRow, type PlayerSheets } from "./playerSheet";

function item(over: Partial<Item>): Item {
  return { id: "i1", user_id: "u1", name: "Item", item_type: "armor", rarity: "mundane", armor: null, mechanics: {}, tags: [], description: "", ...over } as Item;
}

const CHAIN_MAIL = item({ id: "chain", name: "Chain Mail", armor: { kind: "body", category: "heavy", base: 16, dex: "none" } });
const SHIELD = item({ id: "shield", name: "Shield", item_type: "shield", armor: { kind: "shield", bonus: 2 } });

function row(over: Partial<PlayerSheetRow> = {}): PlayerSheetRow {
  return {
    id: "pm-nessa", ruleset: "2014", class_choices: {}, rule_effects: [],
    str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, saving_throw_proficiencies: [], wildshape_state: null, speed: 30, levels_spent: 1, custom_attacks: [], spell_slots: [], resources_used: {},
    ...over,
  };
}

function worn(itemId: string, slot: PartyInventoryItem["slot"], carriedBy = "pm-nessa"): PartyInventoryItem {
  return { id: `inv-${itemId}-${carriedBy}`, item_id: itemId, library_item_id: null, carried_by: carriedBy, location: "equipped", slot, is_attuned: false, is_identified: true, quality: "standard" } as PartyInventoryItem;
}

function sheets(over: Partial<PlayerSheets> = {}): PlayerSheets {
  return sheetsOf({ members: [row()], inventory: [], items: [CHAIN_MAIL, SHIELD], beasts: [], casting: NO_CASTING, ...over });
}

const form = (over: Partial<WildshapeState> = {}): WildshapeState =>
  ({ monster_id: "bear", beast_name: "Brown Bear", beast_image_url: null, beast_hp: 34, beast_max_hp: 34, beast_ac: "11", beast_dex: 10, ...over });

describe("playerArmorClass", () => {
  // PHB 2014 "Armor": chain mail is AC 16 and heavy armour ignores Dexterity; a shield adds 2. 16 + 2 = 18, though Dex 14 is +2.
  it("fails if worn armour and shield are not counted (the server would use the unarmoured 10 + Dex = 12)", () => {
    const s = sheets({ inventory: [worn("chain", "body"), worn("shield", "off_hand")] });
    expect(playerArmorClass(s, "pm-nessa", [])).toBe(18);
  });

  // PHB 2014 "Armor Class": with no armour, AC is 10 + the Dexterity modifier; Dex 14 is +2, so 12.
  it("fails if another character's armour is counted for this one", () => {
    const s = sheets({
      members: [row(), row({ id: "pm-other" })],
      inventory: [worn("chain", "body", "pm-other")],
    });
    expect(playerArmorClass(s, "pm-nessa", [])).toBe(12);
    expect(playerArmorClass(s, "pm-other", [])).toBe(16);
  });

  // The beast's AC replaces all of the character's own while shaped (PHB 2014 "Wild Shape": the beast's game statistics).
  it("fails if a Wild Shaped druid is rolled against their own armour instead of the beast's 11", () => {
    const s = sheets({ members: [row({ wildshape_state: form({ beast_ac: "11" }) })], inventory: [worn("chain", "body")] });
    expect(playerArmorClass(s, "pm-nessa", [])).toBe(11);
  });

  // PHB 2014 "Barbarian: Unarmored Defense": 10 + Dex + Con with no armour. #1284: only the primary class was asked, so a
  // Fighter 3 / Barbarian 2 was worked out at the plain 10 + Dex = 12. Now the features a member holds decide, whichever class gave them.
  it("fails if a feature's Unarmored Defense is ignored, or another character's feature is used", () => {
    const s = sheets({
      members: [row(), row({ id: "pm-fighter" })],
      granted: { "pm-nessa": grantedOf({ feature: { id: "ud", name: "Unarmored Defense" }, classLevel: 2, mechanics: { passive: [BARBARIAN_UNARMORED_DEFENSE_EFFECT] } }), "pm-fighter": [] },
    });
    expect(playerArmorClass(s, "pm-nessa", [])).toBe(14); // 10 + 2 + 2
    expect(playerArmorClass(s, "pm-fighter", [])).toBe(12); // holds no feature: plain 10 + Dex
  });

  // PHB 2014 "Shield of Faith": +2 AC. Bug caught: the sheet's AC ignored the boon (so the server added it on top, or dropped it for a
  // character), or the boon was counted twice (once by the engine, once by the caller).
  it("counts a boon once, for a character in armour and for the beast form they wear", () => {
    const shield = [{ name: "Shield of Faith", grants: { ac: 2 } }];
    const armoured = sheets({ inventory: [worn("chain", "body")] });
    expect(playerArmorClass(armoured, "pm-nessa", shield)).toBe(18);
    const shaped = sheets({ members: [row({ wildshape_state: form({ beast_ac: "11" }) })] });
    expect(playerArmorClass(shaped, "pm-nessa", shield)).toBe(13);
  });

  // SRD "Mage Armor": base AC 13 + Dex while not wearing armor. Bug caught: a Mage Armor condition on a character changing nothing, or
  // lowering the AC of one in armour.
  it("works out Mage Armor from the condition, and not over armour", () => {
    expect(playerArmorClass(sheets(), "pm-nessa", [{ name: "Mage Armor" }])).toBe(15); // 13 + 2
    expect(playerArmorClass(sheets({ inventory: [worn("chain", "body")] }), "pm-nessa", [{ name: "Mage Armor" }])).toBe(16);
  });

  it("fails if a character whose row was not read is given an armour class anyway", () => {
    expect(playerArmorClass(sheets(), "pm-nobody", [])).toBeNull();
  });
});

describe("playerSaveBonus", () => {
  // PHB 2014 "Saving Throws": the ability modifier, plus the proficiency bonus when proficient. Con 14 is +2; proficient, +2 more.
  it("fails if the proficiency bonus is left off a proficient save, or added to one they lack", () => {
    const s = sheets({ members: [row({ saving_throw_proficiencies: ["con"], proficiency_bonus: 3 })] });
    expect(playerSaveBonus(s, "pm-nessa", "con")).toBe(5); // +2 + 3
    expect(playerSaveBonus(s, "pm-nessa", "dex")).toBe(2); // +2, not proficient
  });

  // PHB 2014 "Ability Scores and Modifiers": Str 8 is -1 (rounded down).
  it("fails if a low score's penalty is dropped", () => {
    expect(playerSaveBonus(sheets({ members: [row({ str: 8 })] }), "pm-nessa", "str")).toBe(-1);
  });

  // PHB 2014 "Wild Shape": the beast's Str, Dex and Con replace yours, mental scores stay. Bear Str 19 (+4), Con 16 (+3); Int 16 (+3) stays.
  it("fails if a shaped character saves with their own physical scores, or loses their own mental ones", () => {
    const s = sheets({
      members: [row({ str: 8, int: 16, wildshape_state: form(), saving_throw_proficiencies: ["con"], proficiency_bonus: 3 })],
      beasts: [{ id: "bear", stat_block: { str: 19, dex: 10, con: 16 } }],
    });
    expect(playerSaveBonus(s, "pm-nessa", "str")).toBe(4);
    expect(playerSaveBonus(s, "pm-nessa", "con")).toBe(6); // +3 and the proficiency bonus 3
    expect(playerSaveBonus(s, "pm-nessa", "int")).toBe(3);
  });

  it("falls back to their own scores when the form's stat block is unknown, rather than guessing the beast's", () => {
    const s = sheets({ members: [row({ str: 8, wildshape_state: form() })] });
    expect(playerSaveBonus(s, "pm-nessa", "str")).toBe(-1);
  });

  // DMG 2014 ch. 7 "Ring of Protection": +1 to AC and saving throws while worn and attuned. Con 14 is +2, so +3; every save gets it.
  // Unattuned it adds nothing (the rule says attunement is required), and a Bracers of Defense never touches saves. The ring's
  // bonus is an effect of the ring (`d20_bonus` on saves), so it reaches the roll through the engine and `playerSaveBonus` is the sheet alone.
  // Bug caught: the bonus was added both by the sheet and by the engine's answer (counted twice), or by one of them only on some paths.
  it("a worn, attuned Ring of Protection adds +1 to a save once, through the engine; unattuned it adds nothing", () => {
    const ringEffects: PassiveEffect[] = [
      { kind: "ac_bonus", add: [{ kind: "flat", value: 1 }], when: { attuned: true } },
      { kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }], when: { attuned: true } },
    ];
    const ring = item({ id: "ring", name: "Ring of Protection", item_type: "ring", mechanics: { passive: ringEffects } });
    const bracers = item({ id: "bracers", name: "Bracers of Defense", item_type: "wondrous_item", mechanics: { passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 2 }], when: { attuned: true } }] } });
    const attuned = (p: PartyInventoryItem): PartyInventoryItem => ({ ...p, is_attuned: true });
    const serverSave = (s: PlayerSheets, ability: SaveAbility): number | null => {
      const sheet = playerSaveBonus(s, "pm-nessa", ability);
      return sheet === null ? null : sheet + saveRollMode({ creature: { conditions: [], ...playerD20Extras(s, "pm-nessa") }, ability, ruleset: "2014" }).bonus;
    };
    const withRing = sheets({ items: [ring, bracers], inventory: [attuned(worn("ring", "ring")), attuned(worn("bracers", "hands"))] });
    expect(playerSaveBonus(withRing, "pm-nessa", "con")).toBe(2); // the sheet alone: Con 14
    expect(serverSave(withRing, "con")).toBe(3);
    expect(serverSave(withRing, "int")).toBe(1); // Int 10 is +0, ring +1; the bracers add nothing
    expect(serverSave(sheets({ items: [ring], inventory: [worn("ring", "ring")] }), "con")).toBe(2);
  });

  // A Wild Shaped character saves on the beast's statistics and their gear does not work: the ring adds nothing (Con 16 is +3).
  it("fails if a Wild Shaped character still adds a worn ring to a save", () => {
    const ring = item({ id: "ring", name: "Ring of Protection", item_type: "ring", mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }] }] } });
    const s = sheets({
      members: [row({ wildshape_state: form() })],
      items: [ring],
      inventory: [{ ...worn("ring", "ring"), is_attuned: true }],
      beasts: [{ id: "bear", stat_block: { str: 19, dex: 10, con: 16 } }],
    });
    expect(playerSaveBonus(s, "pm-nessa", "con")).toBe(3);
    expect(playerD20Extras(s, "pm-nessa").items).toEqual([]);
  });

  // Bug caught: an unidentified magic ring gave its bonus to the server's rolls, which the player cannot know about.
  it("an unidentified item adds nothing to the server's rolls", () => {
    const ring = item({ id: "ring", name: "Ring", item_type: "ring", mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }] }] } });
    const s = sheets({ items: [ring], inventory: [{ ...worn("ring", "ring"), is_identified: false }] });
    expect(playerD20Extras(s, "pm-nessa").items).toEqual([]);
  });

  it("fails if a character whose row was not read is given a bonus anyway", () => {
    expect(playerSaveBonus(sheets(), "pm-nobody", "dex")).toBeNull();
  });
});

describe("playerSkillCheck", () => {
  // PHB 2014 ch. 7 "Proficiency Bonus": a proficient skill adds the bonus, expertise doubles it. Dex 14 is +2, proficiency +2: Stealth +4;
  // with expertise +6; unproficient +2. Bug: the server rolls a rogue's Stealth with Dex alone, so a trained hider is found as often as anyone.
  // The roll must also say whether it is proficient: Jack of All Trades (PHB 2014 "Bard") waits on that, and a test that leaves it out never gets it.
  it("adds proficiency or expertise to the ability modifier, and says whether the roll is proficient", () => {
    const check = (level: "proficient" | "expertise" | "none") =>
      playerSkillCheck(sheets({ members: [row({ skill_proficiencies: { stealth: level } as PlayerSheetRow["skill_proficiencies"] })] }), "pm-nessa", "stealth");
    const roll = (proficient: boolean) => ({ roll: "check", ability: "dex", skill: "stealth", proficient });
    expect(check("proficient")).toEqual({ base: 4, test: roll(true) });
    expect(check("expertise")).toEqual({ base: 6, test: roll(true) });
    expect(check("none")).toEqual({ base: 2, test: roll(false) });
  });

  // Wis 10 is +0 and Perception is untrained; a row the server did not read has no bonus to give.
  it("is null for a character whose row was not read", () => {
    expect(playerSkillCheck(sheets(), "pm-nobody", "perception")).toBeNull();
  });
});

describe("playerD20Extras", () => {
  const archery = { feature: { id: "option:fighting_style:archery", name: "Archery" }, classLevel: 3, mechanics: { passive: [] } };

  // Bug caught: the server judging a player's roll by conditions alone (the wave 4 seam left empty), so a feature's d20 effect never reached it.
  it("hands over the features a member holds with the level, proficiency and scores their rolls read", () => {
    const s = sheets({ members: [row({ levels_spent: 4 })], granted: { "pm-nessa": grantedOf(archery) } });
    expect(playerD20Extras(s, "pm-nessa")).toEqual({ features: [archery], items: [], wearing: { armor: "none", wornArmor: null, shield: null }, level: 4, proficiencyBonus: 2, abilityScores: { str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 10 }, toggles: [] });
  });

  // Bug caught: a Wild Shaped character's roll scaled with their own Strength, Dexterity and Constitution instead of the beast's.
  it("reads a Wild Shape form's physical scores", () => {
    const s = sheets({ members: [row({ wildshape_state: form() })], beasts: [{ id: "bear", stat_block: { str: 19, dex: 10, con: 16 } }] });
    expect(playerD20Extras(s, "pm-nessa").abilityScores).toMatchObject({ str: 19, dex: 10, con: 16, wis: 10 });
    // The form wears nothing: no `wearing` is stated for it.
    expect(playerD20Extras(s, "pm-nessa").wearing).toBeUndefined();
  });

  it("answers nothing for a character whose row was not read, and no features for one that holds none", () => {
    expect(playerD20Extras(sheets(), "pm-nobody")).toEqual({});
    expect(playerD20Extras(sheets(), "pm-nessa").features).toEqual([]);
  });
});

describe("playerHpMax", () => {
  const toughness = { feature: { id: "dwarven-toughness", name: "Dwarven Toughness" }, mechanics: { passive: [{ kind: "hp_max" as const, add: [{ kind: "level" as const, of: "character" as const, per: 1 }] }] } };
  const held = (conditions: { name: string; level?: number }[] = []) => ({ max_hp: 40, conditions });

  // Bug: the AI turn prompt and the MCP party list told the stored hit dice number, so Dwarven Toughness never reached the narrator.
  it("adds what the character's features give to the stored number, at the levels it has spent", () => {
    const hp = playerHpMax(sheets({ members: [row({ levels_spent: 5 })], granted: { "pm-nessa": grantedOf(toughness) } }), "pm-nessa", held());
    expect(hp?.max).toBe(45);
  });

  // Bug: a character with Exhaustion 4 was told its seeded maximum.
  it("halves it after the adds under 2014 Exhaustion 4, and is null for a character whose row was not read", () => {
    const s = sheets({ members: [row({ levels_spent: 5 })], granted: { "pm-nessa": grantedOf(toughness) } });
    expect(playerHpMax(s, "pm-nessa", held([{ name: "Exhaustion", level: 4 }]))?.max).toBe(22);
    expect(playerHpMax(s, "pm-nobody", held())).toBeNull();
  });
});

describe("the scores the server rolls with", () => {
  const amulet = scoreGear("Amulet of Health", "con", 19, true).item;
  const attuned = (itemId: string, over: Partial<PartyInventoryItem> = {}): PartyInventoryItem => ({ ...worn(itemId, "neck"), is_attuned: true, ...over });
  // Bug caught: the server's Con save read the stored Constitution, so an attuned Amulet of Health left the saving throw at +2 for Con 14.
  it("a Constitution save uses the 19 an attuned Amulet of Health sets, and the stored 14 until it is attuned", () => {
    const withItem = (inv: PartyInventoryItem) => sheets({ items: [amulet], inventory: [inv] });
    expect(playerSaveBonus(withItem(attuned(amulet.id)), "pm-nessa", "con")).toBe(4);
    expect(playerSaveBonus(withItem(attuned(amulet.id, { is_attuned: false })), "pm-nessa", "con")).toBe(2);
  });
  it("an ability check and the d20 extras read them too", () => {
    const s = sheets({ items: [amulet], inventory: [attuned(amulet.id)] });
    expect(playerAbilityModifier(s, "pm-nessa", "con")).toBe(4);
    expect(playerD20Extras(s, "pm-nessa").abilityScores?.con).toBe(19);
  });
});
