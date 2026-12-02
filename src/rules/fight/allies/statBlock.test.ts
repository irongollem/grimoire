import { describe, expect, it } from "vitest";
import type { Item } from "@/types/item.types";
import type { PartyInventoryItem } from "@/types/inventory.types";
import { NO_CASTING, type PlayerSheetRow, type PlayerSheets } from "../playerSheet";
import { grantedOf, sheetsOf } from "@/test/playerSheets";
import { allyAttackSpend, allySneakAttack, allyStatBlock } from "./statBlock";
import type { RulesetKey } from "@/types/ruleset.types";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { FeatureMechanics } from "@/rules/features/mechanics.types";
import { catalogueRow, grantedFromCatalogue } from "@/test/catalogueGrants";
import { scoreGear } from "@/test/wornScoreGear";
import { settleSpend } from "../pcAttacks/gear";
import type { StatBlockEntry } from "@/types/statBlock.types";
import { thrownDropOf } from "@/rules/fight/pcAttacks/gear";

const DAGGER = {
  id: "dagger", name: "Dagger", item_type: "weapon", armor: null, mechanics: {}, properties: ["finesse", "light", "thrown"], tags: [], subtype: null, charges: null,
  weapon_range: "20/60", damage_rolls: [{ dice: "1d4", type: "piercing" }],
} as unknown as Item;

const SHORTBOW = {
  id: "bow", name: "Shortbow", item_type: "weapon", armor: null, mechanics: {}, properties: ["ammunition", "two-handed"], tags: [], subtype: "Shortbow", charges: null, weapon_range: "80/320",
  damage_rolls: [{ dice: "1d6", type: "piercing" }],
} as unknown as Item;
const CLAWS: StatBlockEntry = { name: "Claws", description: "", structured: { kind: "attack", source: "manual", attack: { delivery: "melee", bonus: 6, hit: [{ dice: "1d8+4", type: "slashing" }] } } };
const FORM = { monster_id: "m-bear", beast_name: "Brown Bear", beast_image_url: null, beast_hp: 34, beast_max_hp: 34, beast_ac: "11", beast_dex: 10 } as PlayerSheetRow["wildshape_state"];
const BEAR = { id: "m-bear", stat_block: { str: 19, dex: 10, con: 16, speed: "40 ft.", actions: [CLAWS] } } as PlayerSheets["beasts"][number];

/** A plain carried stack: ammunition and the like, with no item behind it. */
const stack = (id: string, name: string, quantity: number, location: PartyInventoryItem["location"], over: Partial<PartyInventoryItem> = {}) =>
  ({ id, item_id: null, library_item_id: null, name, quantity, carried_by: "pm-1", slot: null, location, is_container: false, container_id: null, current_charges: null, quality: "standard", ...over }) as unknown as PartyInventoryItem;

const held = (id: string, itemId: string, name: string, over: Partial<PartyInventoryItem> = {}) =>
  ({ id, item_id: itemId, library_item_id: null, name, quantity: 1, carried_by: "pm-1", slot: "main_hand", ...over }) as unknown as PartyInventoryItem;

function sheets(over: { member?: Partial<PlayerSheetRow>; inventory?: PartyInventoryItem[]; items?: Item[] } = {}): PlayerSheets {
  return sheetsOf({
    members: [{
      id: "pm-1", ruleset: "2014", class_choices: {}, rule_effects: [],
      str: 8, dex: 16, con: 12, int: 14, wis: 10, cha: 10, proficiency_bonus: 2, saving_throw_proficiencies: [], speed: 25, levels_spent: 1, custom_attacks: [], spell_slots: [],
      wildshape_state: null, resources_used: {}, ...over.member,
    }],
    inventory: over.inventory ?? [],
    items: over.items ?? [],
    beasts: [], casting: NO_CASTING,
  });
}

const namesOf = (block: ReturnType<typeof allyStatBlock>) => (block?.actions ?? []).map((a) => a.name);

describe("allyStatBlock scores", () => {
  const MACE = { id: "mace", name: "Mace", item_type: "weapon", armor: null, mechanics: {}, properties: [], tags: [], subtype: null, charges: null, weapon_range: null, damage_rolls: [{ dice: "1d6", type: "bludgeoning" }] } as unknown as Item;
  const belt = scoreGear("Belt of Hill Giant Strength", "str", 21, true).item;
  const wearBelt = (attuned: boolean) => ({ id: "inv-belt", item_id: belt.id, library_item_id: null, carried_by: "pm-1", location: "equipped", slot: "belt", is_attuned: attuned, is_identified: true, quality: "standard" }) as unknown as PartyInventoryItem;
  const swing = (attuned: boolean) => allyStatBlock(sheets({ inventory: [held("inv-mace", "mace", "Mace"), wearBelt(attuned)], items: [MACE, belt] }), "pm-1");
  // Bug caught: the ally's block and its swings read the stored Strength 8, so a Belt of Giant Strength left the mace at -1 to hit instead of +5 (21 is +5, proficiency +2 on top).
  it("swings with the Strength an attuned Belt of Giant Strength sets", () => {
    expect(swing(true)).toMatchObject({ str: 21 });
    const mace = swing(true)?.actions?.find((a) => a.name === "Mace");
    expect(mace?.structured.attack?.bonus).toBe(7);
    expect(swing(false)).toMatchObject({ str: 8 });
    expect(swing(false)?.actions?.find((a) => a.name === "Mace")?.structured.attack?.bonus).toBe(1);
  });
});

describe("allyStatBlock", () => {
  // Bug caught: the block ignoring the sheet's speed, so an ally walked at a stand-in speed. Armour class is the sheet's worked-out
  // one (PHB 2014 "Armor Class": 10 + Dexterity modifier unarmoured, Dex 16 is +3).
  it("carries the sheet's scores, speed and armour class", () => {
    const block = allyStatBlock(sheets(), "pm-1");
    expect(block).toMatchObject({ armor_class: 13, speed: "25 ft", str: 8, dex: 16, int: 14 });
  });

  // Bug caught: an ally the server plays walked at the stored number, so Fast Movement never reached the Narrator's moves; and the block
  // carried a condition (Grappled) the fight puts on again, so the speed was stopped twice.
  it("states the speed the features and gear make, and leaves conditions to the fight", () => {
    const fast = { feature: { id: "fm", name: "Fast Movement" }, mechanics: { passive: [{ kind: "speed", mode: "walk", op: "add", value: [{ kind: "flat", value: 10 }] }] } };
    const withFeature = { ...sheets(), granted: { "pm-1": grantedOf(fast as never) } } as unknown as PlayerSheets;
    expect(allyStatBlock(withFeature, "pm-1")?.speed).toBe("35 ft");
    expect(allyStatBlock(withFeature, "pm-1", undefined, false, [{ name: "Grappled" }])?.speed).toBe("35 ft");
  });

  // Bug caught: a lantern carried in hand as free text offered to the AI as a proficient 1d4 weapon.
  it("never offers something held in free text", () => {
    const inventory = [held("inv-1", "dagger", "Dagger"), stack("inv-2", "Lantern", 1, "equipped", { slot: "off_hand" })];
    const names = namesOf(allyStatBlock(sheets({ inventory, items: [DAGGER] }), "pm-1"));
    expect(names).toContain("Dagger");
    expect(names).not.toContain("Lantern");
  });

  // Bug caught: the Improvised Weapon row (no proficiency, any object) turned into an attack the ally can make.
  it("offers Unarmed Strike and never the Improvised Weapon", () => {
    expect(namesOf(allyStatBlock(sheets(), "pm-1"))).toEqual(["Unarmed Strike"]);
  });

  // Bug caught: a held weapon missing from the block, or a thrown weapon overwriting the stab of the same name. Dexterity 16 is +3,
  // proficiency +2: +5 to hit, 1d4+3 damage; the throw reaches 60 feet at the weapon's long range.
  it("lists a held dagger to stab with and to throw, apart", () => {
    const block = allyStatBlock(sheets({ inventory: [held("i1", "dagger", "Dagger")], items: [DAGGER] }), "pm-1");
    expect(namesOf(block)).toEqual(["Dagger", "Unarmed Strike", "Dagger (thrown)"]);
    const stab = block?.actions?.[0].structured.attack;
    expect(stab).toMatchObject({ delivery: "melee", bonus: 5, hit: [{ dice: "1d4+3", type: "piercing" }] });
    expect(block?.actions?.[2].structured.attack).toMatchObject({ delivery: "ranged", bonus: 5, range: { normal: 20, long: 60 } });
  });

  // Bug caught: two held daggers giving two entries of one name, so a swing named "Dagger" could mean either and the list repeated itself.
  it("names each attack once when two held weapons share a name", () => {
    const block = allyStatBlock(sheets({ inventory: [held("i1", "dagger", "Dagger"), held("i2", "dagger", "Dagger", { slot: "off_hand" })], items: [DAGGER] }), "pm-1");
    expect(namesOf(block)).toEqual(["Dagger", "Unarmed Strike", "Dagger (thrown)"]);
  });

  // Bug caught: a weapon in the pack (not held) swung as if drawn.
  it("leaves out a weapon that is carried but not held", () => {
    const block = allyStatBlock(sheets({ inventory: [held("i1", "dagger", "Dagger", { slot: "other" })], items: [DAGGER] }), "pm-1");
    expect(namesOf(block)).toEqual(["Unarmed Strike"]);
  });

  // Bug caught: another character's held weapon read as this member's.
  it("reads only what this member carries", () => {
    const block = allyStatBlock(sheets({ inventory: [held("i1", "dagger", "Dagger", { carried_by: "pm-2" })], items: [DAGGER] }), "pm-1");
    expect(namesOf(block)).toEqual(["Unarmed Strike"]);
  });

  // A custom attack with a bonus is an attack; one with nothing to roll (an auto-hit or a save) is not. Bug caught: a custom
  // attack with no bonus offered, which the rules could only roll against nothing.
  it("lists a custom attack with a bonus and drops one without", () => {
    const block = allyStatBlock(sheets({ member: { custom_attacks: [
      { id: "c1", name: "Spark", attack_bonus: 4, damage: "1d6", damage_type: "fire" },
      { id: "c2", name: "Aura", attack_bonus: null, damage: "1d6", damage_type: "radiant" },
    ] as PlayerSheetRow["custom_attacks"] } }), "pm-1");
    expect(namesOf(block)).toEqual(["Unarmed Strike", "Spark"]);
  });

  // Bug caught: a member never read played as an ally anyway.
  it("is null for a member whose sheet was not read", () => {
    expect(allyStatBlock(sheets(), "pm-ghost")).toBeNull();
  });

  // Bug caught: a Wild Shaped member whose form was not read played from the sheet of their own body.
  it("is null for a Wild Shaped member whose form's block was not read", () => {
    expect(allyStatBlock(sheets({ member: { wildshape_state: FORM } }), "pm-1")).toBeNull();
    expect(allyStatBlock({ ...sheets({ member: { wildshape_state: FORM } }), beasts: [{ id: "m-bear", stat_block: { str: 19, dex: 10, con: 16 } }] }, "pm-1")).toBeNull();
  });

  // PHB 2014 "Wild Shape": the beast's game statistics replace the character's, who keeps Intelligence, Wisdom and Charisma. Bug caught:
  // the form's block built from the character (their speed, their weapons, their physical scores), or the mental scores taken from the beast.
  it("fights as the form: its actions, speed and physical scores, with the character's own mind", () => {
    const block = allyStatBlock({ ...sheets({ member: { wildshape_state: FORM }, inventory: [held("i1", "dagger", "Dagger")], items: [DAGGER] }), beasts: [BEAR] }, "pm-1");
    expect(block).toMatchObject({ armor_class: 11, speed: "40 ft.", str: 19, dex: 10, con: 16, int: 14, wis: 10, cha: 10 });
    expect(namesOf(block)).toEqual(["Claws"]);
  });

  // Bug caught: a beast's spellcasting or legendary actions carried into a form (a form casts and acts only through its attacks).
  it("leaves spellcasting and legendary actions behind", () => {
    const odd = { ...BEAR, stat_block: { ...BEAR.stat_block, spellcasting: { ability: "wis" }, legendary_actions: [CLAWS] } } as unknown as PlayerSheets["beasts"][number];
    const block = allyStatBlock({ ...sheets({ member: { wildshape_state: FORM } }), beasts: [odd] }, "pm-1");
    expect(block?.spellcasting).toBeUndefined();
    expect(block?.legendary_actions).toBeUndefined();
  });

  // PHB 2014 "Ammunition": an archer with no arrows has no shot. Bug caught: the shot offered with an empty quiver.
  it("offers a held bow only while ammunition is left", () => {
    const bow = [held("b1", "bow", "Shortbow")];
    expect(namesOf(allyStatBlock(sheets({ inventory: bow, items: [SHORTBOW] }), "pm-1"))).toEqual(["Unarmed Strike"]);
    expect(namesOf(allyStatBlock(sheets({ inventory: [...bow, stack("a1", "Arrows", 3, "belt")], items: [SHORTBOW] }), "pm-1"))).toEqual(["Unarmed Strike", "Shortbow"]);
  });

  // Bug caught: arrows carried by another character shot by this one.
  it("does not shoot another member's arrows", () => {
    const stolen = stack("a1", "Arrows", 3, "belt", { carried_by: "pm-2" });
    expect(namesOf(allyStatBlock(sheets({ inventory: [held("b1", "bow", "Shortbow"), stolen], items: [SHORTBOW] }), "pm-1"))).toEqual(["Unarmed Strike"]);
  });

  // Bug caught: bolts spent on a bow (a stack is matched to the weapon's ammunition kind).
  it("does not shoot bolts from a bow", () => {
    expect(namesOf(allyStatBlock(sheets({ inventory: [held("b1", "bow", "Shortbow"), stack("a1", "Crossbow Bolts", 5, "belt")], items: [SHORTBOW] }), "pm-1"))).toEqual(["Unarmed Strike"]);
  });

  // Bug caught: a throw offered for a stack with nothing in it (the browser disables it: "None left to throw").
  it("offers no throw when the stack holds none", () => {
    expect(namesOf(allyStatBlock(sheets({ inventory: [held("i1", "dagger", "Dagger", { quantity: 0 })], items: [DAGGER] }), "pm-1"))).toEqual(["Dagger", "Unarmed Strike"]);
  });

  // A weapon with an internal magazine uses its charges (app rule, `useAmmoConsumption`). Bug caught: a spent magazine still offered.
  it("offers a charged ranged weapon only while it has charges", () => {
    const gun = { id: "gun", name: "Laser Rifle", item_type: "weapon", armor: null, mechanics: {}, properties: ["ammunition"], tags: [], subtype: "ranged", charges: 4, weapon_range: "100/300", damage_rolls: [{ dice: "1d8", type: "radiant" }] } as unknown as Item;
    const spent = allyStatBlock(sheets({ inventory: [held("g1", "gun", "Laser Rifle", { current_charges: 0 })], items: [gun] }), "pm-1");
    const loaded = allyStatBlock(sheets({ inventory: [held("g1", "gun", "Laser Rifle", { current_charges: 1 })], items: [gun] }), "pm-1");
    expect(namesOf(spent)).toEqual(["Unarmed Strike"]);
    expect(namesOf(loaded)).toEqual(["Unarmed Strike", "Laser Rifle"]);
  });
});

describe("allyAttackSpend", () => {
  const archer = (arrows: PartyInventoryItem[]) => sheets({ inventory: [held("b1", "bow", "Shortbow"), ...arrows], items: [SHORTBOW] });

  // Stacks are drawn quiver (a container), then belt, then backpack (`useAmmoConsumption`). Bug caught: the backpack stack spent while a
  // quiver of arrows sits on the belt, or the first stack in the list spent whatever it is.
  it("takes the arrow from the belt before the backpack", () => {
    const spend = allyAttackSpend(archer([stack("pack", "Arrows", 10, "backpack"), stack("belt", "Arrows", 5, "belt")]), "pm-1", "Shortbow");
    expect(spend?.writes).toEqual([{ kind: "quantity", inventoryId: "belt", quantity: 4 }]);
  });

  it("takes the arrow from a quiver before the belt", () => {
    const quiver = stack("quiver", "Quiver", 1, "belt", { is_container: true });
    const spend = allyAttackSpend(archer([stack("belt", "Arrows", 5, "belt"), quiver, stack("in", "Arrows", 7, "container", { container_id: "quiver" })]), "pm-1", "Shortbow");
    expect(spend?.writes).toEqual([{ kind: "quantity", inventoryId: "in", quantity: 6 }]);
  });

  // Bug caught: an empty stack picked ahead of one with arrows in it.
  it("skips a stack with nothing left", () => {
    const spend = allyAttackSpend(archer([stack("dry", "Arrows", 0, "belt"), stack("pack", "Arrows", 2, "backpack")]), "pm-1", "Shortbow");
    expect(spend?.writes).toEqual([{ kind: "quantity", inventoryId: "pack", quantity: 1 }]);
  });

  // Bug caught: a charged ammunition stack losing a unit of quantity instead of a charge.
  it("takes a charge from a charged stack", () => {
    const cell = { id: "cell", name: "Energy Arrow", item_type: "ammunition", armor: null, mechanics: {}, properties: [], tags: ["arrow"], subtype: null, charges: 6 } as unknown as Item;
    const row = stack("c1", "Energy Arrow", 1, "belt", { item_id: "cell", current_charges: 3 });
    const spend = allyAttackSpend(sheets({ inventory: [held("b1", "bow", "Shortbow"), row], items: [SHORTBOW, cell] }), "pm-1", "Shortbow");
    expect(spend?.writes).toEqual([{ kind: "charges", inventoryId: "c1", charges: 2 }]);
  });

  // Bug caught: a thrown weapon spending nothing, or leaving no record of where it fell. PHB 2014 "Thrown".
  it("spends the dagger of a throw and says what lies on the ground", () => {
    const spend = allyAttackSpend(sheets({ inventory: [held("i1", "dagger", "Dagger", { quantity: 3 })], items: [DAGGER] }), "pm-1", "Dagger (thrown)");
    expect(spend).toMatchObject({ memberId: "pm-1", writes: [{ kind: "quantity", inventoryId: "i1", quantity: 2 }], drop: { name: "Dagger", itemRef: "dagger" } });
  });

  // Bug caught: a stab throwing the dagger (only "Dagger (thrown)" does).
  it("spends nothing for a melee attack, and nothing for a name not on the block", () => {
    const s = sheets({ inventory: [held("i1", "dagger", "Dagger")], items: [DAGGER] });
    expect(allyAttackSpend(s, "pm-1", "Dagger")).toBeNull();
    expect(allyAttackSpend(s, "pm-1", "Fireball")).toBeNull();
  });

  // Bug caught: a form's attack that shares a name with one of the druid's own weapons spending that weapon's arrows.
  it("spends nothing for a Wild Shaped member, whatever its attack is called", () => {
    const bowLike = { id: "m-bear", stat_block: { ...BEAR.stat_block, actions: [{ ...CLAWS, name: "Shortbow" }] } } as PlayerSheets["beasts"][number];
    const s = { ...archer([stack("belt", "Arrows", 5, "belt")]), beasts: [bowLike] };
    s.members[0] = { ...s.members[0], wildshape_state: FORM };
    expect(allyAttackSpend(s, "pm-1", "Shortbow")).toBeNull();
  });
});

describe("settleSpend", () => {
  // Bug caught: two attacks of one request both writing "one fewer than the stack began with".
  it("leaves the inventory as the spend writes it, so the next attack sees the stack the first left", () => {
    const inventory = [stack("a", "Arrows", 5, "belt"), stack("b", "Arrows", 1, "backpack"), stack("c", "Arrows", 2, "backpack", { current_charges: null })];
    settleSpend(inventory, { memberId: "pm-1", action: "x", drop: null, writes: [{ kind: "quantity", inventoryId: "a", quantity: 4 }, { kind: "remove", inventoryId: "b" }, { kind: "charges", inventoryId: "c", charges: 9 }] });
    expect(inventory.map((i) => [i.id, i.quantity, i.current_charges])).toEqual([["a", 4, null], ["c", 2, 9]]);
  });
});

describe("allySneakAttack", () => {
  const withGranted = (granted: GrantedFeature[]): PlayerSheets => {
    const s = sheets({ inventory: [held("i1", "dagger", "Dagger")], items: [DAGGER] });
    return { ...s, granted: { "pm-1": granted } };
  };
  const rogue = (ruleset: RulesetKey = "2014", levels = 1): PlayerSheets => withGranted(grantedFromCatalogue(ruleset, [{ className: "Rogue", levels }]));
  const sneakRow = (over: Partial<FeatureMechanics> = {}): FeatureMechanics => ({
    scaling: { label: "Hidden Knife", values: { "1": "1d4", "3": "2d4" } },
    riders: [{ label: "Hidden Knife", dice: { kind: "scaling" }, applies_to: "finesse_or_ranged", once_per_turn: true, auto: true, needs: "advantage_or_adjacent_ally" }],
    ...over,
  });
  const homebrew = (mechanics: FeatureMechanics, level = 3): GrantedFeature => ({
    feature: catalogueRow("hb", "Whatever", mechanics), mechanics, scalingValue: level >= 3 ? "2d4" : "1d4",
    grant: { kind: "class", className: "Cutpurse", subclassName: null, classLevel: level, levelsGained: [1] },
  });

  // PHB 2014 "Sneak Attack": 1d6 at 1st level on a finesse weapon (the dagger's stab and its throw), not on bare hands (Unarmed Strike is not a weapon attack).
  // Bug caught: a catalogue row that loses its rider or scaling (the only source), or a rider offered on the fists.
  it("gives a Rogue's dagger 1d6 and not their fists", () => {
    expect(allySneakAttack(rogue(), "pm-1", "Dagger")).toEqual([{ dice: "1d6", type: null, needs: "advantage_or_adjacent_ally" }]);
    expect(allySneakAttack(rogue(), "pm-1", "Unarmed Strike")).toBeNull();
  });

  // The 2024 row reads the same: 2d6 at 3rd level, from the 2024 catalogue entry. Bug caught: one edition's row emptied.
  it("grows with the Rogue's level in both editions", () => {
    expect(allySneakAttack(rogue("2024", 3), "pm-1", "Dagger")?.[0].dice).toBe("2d6");
    expect(allySneakAttack(rogue("2014", 3), "pm-1", "Dagger")?.[0].dice).toBe("2d6");
  });

  // Bug caught: a Wild Shaped Rogue whose form has an attack named like the held dagger sneak attacking with the beast's claws.
  it("gives a Wild Shaped member nothing", () => {
    const s = rogue();
    s.members[0] = { ...s.members[0], wildshape_state: FORM };
    expect(allySneakAttack(s, "pm-1", "Dagger")).toBeNull();
  });

  // A class nobody has heard of with the same data (a once-per-turn rider with the condition) gets the same thing, with its own dice.
  // Bug caught: Sneak Attack recognised by the Rogue's name or the feature's.
  it("gives a homebrew class's once-per-turn rider its own dice", () => {
    expect(allySneakAttack(withGranted([homebrew(sneakRow())]), "pm-1", "Dagger")).toEqual([{ dice: "2d4", type: null, needs: "advantage_or_adjacent_ally" }]);
  });

  // The same rider without `auto` is a condition in words the app cannot see: nothing is added. Bug caught: `auto` not required.
  it("gives nothing for a once-per-turn rider that does not apply by itself", () => {
    const { auto: _auto, ...plain } = sneakRow().riders![0];
    expect(allySneakAttack(withGranted([homebrew(sneakRow({ riders: [plain] }))]), "pm-1", "Dagger")).toBeNull();
  });

  // A feature called Sneak Attack on a class called Rogue, with no rider data, adds nothing; a rider that is not once per turn is not this one either.
  // Bug caught: the rule found by its name, or any rider taken for the once-per-turn one.
  it("gives nothing for the name without the data, or for a rider that is not once per turn", () => {
    expect(allySneakAttack(withGranted([homebrew({ scaling: { label: "Sneak Attack", values: { "1": "1d6" } } })]), "pm-1", "Dagger")).toBeNull();
    expect(allySneakAttack(withGranted([homebrew(sneakRow({ riders: [{ label: "Sneak Attack", dice: { kind: "scaling" }, applies_to: "finesse_or_ranged", once_per_turn: false }] }))]), "pm-1", "Dagger")).toBeNull();
  });
});

describe("an ally's weapon carries its own magic (#1359)", () => {
  const magicItem = (over: Record<string, unknown>) => ({ requires_attunement: false, mechanics: {}, ...over }) as unknown as Item;
  const knownRow = (id: string, itemId: string, name: string, over: Partial<PartyInventoryItem> = {}) => held(id, itemId, name, { is_identified: true, is_attuned: false, ...over });
  const attackOf = (block: ReturnType<typeof allyStatBlock>, name: string) => block?.actions?.find((a) => a.name === name)?.structured.attack;

  // PHB 2014 "Monk: Martial Arts": the monk weapon uses the better of Strength and Dexterity; what else the bonus holds (a +1 quarterstaff's) stays.
  // Str 8 (-1), Dex 16 (+3), proficiency +2: the staff alone is -1 + 2 + 1 = +2 to hit and 1d6 + (-1 + 1); with Martial Arts it is +3 + 2 + 1 = +6 and 1d6+4.
  // Bug caught: the Martial Arts swap rebuilt the numbers from the abilities and dropped the +1, or lost the entry's magic.
  it("keeps a monk weapon's bonus and magic when Martial Arts changes the ability", () => {
    const staff = magicItem({ id: "qs", name: "Quarterstaff +1", item_type: "weapon", properties: ["versatile"], tags: [], subtype: "Simple Melee Weapons", charges: null, weapon_range: null, damage_rolls: [{ dice: "1d6", type: "bludgeoning" }], mechanics: { weapon: { attack: 1, damage: 1, magical: true } } });
    const base = sheets({ inventory: [knownRow("i1", "qs", "Quarterstaff +1")], items: [staff] });
    expect(attackOf(allyStatBlock(base, "pm-1"), "Quarterstaff +1")).toMatchObject({ bonus: 2, hit: [{ dice: "1d6+0" }], weapon: { magical: true } });
    const artsFeature = { feature: catalogueRow("hb-ma", "Martial Arts", { scaling: { label: "Martial Arts Die", values: { "1": "1d4" }, use: "unarmed_die" } }), mechanics: { scaling: { label: "Martial Arts Die", values: { "1": "1d4" }, use: "unarmed_die" } }, scalingValue: "1d4", grant: { kind: "class", className: "Wayfarer", subclassName: null, classLevel: 1, levelsGained: [1] } } as unknown as GrantedFeature;
    const monk = { ...base, granted: { "pm-1": [artsFeature] } } as unknown as PlayerSheets;
    expect(attackOf(allyStatBlock(monk, "pm-1"), "Quarterstaff +1")).toMatchObject({ bonus: 6, hit: [{ dice: "1d6+4" }], weapon: { magical: true } });
  });

  // The stack that gives its magic is the stack the shot is spent from: arrows on the belt before the backpack (`availableAmmoFor`). Dex 16 (+3), proficiency +2, a plain bow:
  // +5 to hit with the belt's plain arrows and +6 with a +1 arrow stack there, whichever stack the backpack holds. Bug caught: the first +1 stack found read, not the one a shot draws.
  it("adds the magic of the ammunition stack a shot draws from, and no other", () => {
    const bow = magicItem({ id: "bow", name: "Shortbow", item_type: "weapon", properties: ["ammunition", "two-handed"], tags: [], subtype: "Shortbow", charges: null, weapon_range: "80/320", damage_rolls: [{ dice: "1d6", type: "piercing" }] });
    const magicArrow = magicItem({ id: "arrow1", name: "Arrow +1", item_type: "gear", properties: [], tags: ["arrow"], mechanics: { weapon: { attack: 1, damage: 1, magical: true } } });
    const bowRow = knownRow("i1", "bow", "Shortbow", { location: "equipped" });
    const plainBelt = stack("a1", "Arrows", 5, "belt");
    const magicPack = knownRow("a2", "arrow1", "Arrow +1", { slot: null, location: "backpack", quantity: 5, is_container: false, container_id: null, current_charges: null });
    const magicBelt = knownRow("a3", "arrow1", "Arrow +1", { slot: null, location: "belt", quantity: 5, is_container: false, container_id: null, current_charges: null });
    const shot = (inventory: PartyInventoryItem[]) => attackOf(allyStatBlock(sheets({ inventory, items: [bow, magicArrow] }), "pm-1"), "Shortbow");
    expect(shot([bowRow, plainBelt, magicPack])).toMatchObject({ bonus: 5, weapon: { magical: false } });
    expect(shot([bowRow, magicBelt, magicPack])).toMatchObject({ bonus: 6, hit: [{ dice: "1d6+4" }], weapon: { magical: true } });
  });

  // Bug caught: only a stack's first ammunition tag read, so "Ammunition +1" (it names no kind) could be fired by a bow and by nothing else.
  it("fires ammunition that fits several kinds from any weapon that draws one of them", () => {
    const crossbow = magicItem({ id: "xbow", name: "Light Crossbow", item_type: "weapon", properties: ["ammunition", "two-handed"], tags: [], subtype: "Simple Ranged Weapons", charges: null, weapon_range: "80/320", damage_rolls: [{ dice: "1d8", type: "piercing" }] });
    const anyAmmo = magicItem({ id: "any1", name: "Ammunition +1", item_type: "ammunition", properties: [], tags: ["arrow", "bolt", "bullet", "needle", "firearm-bullet"], mechanics: { weapon: { attack: 1, damage: 1, magical: true } } });
    const inventory = [knownRow("i1", "xbow", "Light Crossbow", { location: "equipped" }), knownRow("a1", "any1", "Ammunition +1", { slot: null, location: "belt", quantity: 5, is_container: false, container_id: null, current_charges: null })];
    expect(attackOf(allyStatBlock(sheets({ inventory, items: [crossbow, anyAmmo] }), "pm-1"), "Light Crossbow")).toMatchObject({ bonus: 6, weapon: { magical: true } });
  });
});

describe("thrownDropOf", () => {
  const dagger = { rarity: "rare", image_url: "/true.webp", description: "It drinks blood." } as unknown as Item;
  const row = (is_identified: boolean) => ({ name: "Odd Dagger", item_id: null, library_item_id: "lib_dagger", quality: "standard", is_identified }) as unknown as PartyInventoryItem;

  // Bug caught: the DM's runner, which reads the whole item, posting an unidentified weapon's rarity, picture and text to the table's chat.
  it("says only what the row is called while the weapon is unidentified", () => {
    expect(thrownDropOf(row(false), dagger)).toMatchObject({ name: "Odd Dagger", rarity: null, imageUrl: null, description: null, identified: false });
  });

  it("describes a weapon its wielder knows, and says they knew it", () => {
    expect(thrownDropOf(row(true), dagger)).toMatchObject({ rarity: "rare", imageUrl: "/true.webp", description: "It drinks blood.", identified: true });
  });

  // Bug caught (#1372): a thrown +1 dagger coming back unattuned, or a weapon nobody was attuned to coming back attuned.
  it("says who was attuned to it", () => {
    const thrown = (is_attuned: boolean) => thrownDropOf({ ...row(true), is_attuned, carried_by: "pm-1" }, dagger).attunedMemberId;
    expect([thrown(true), thrown(false)]).toEqual(["pm-1", null]);
  });
});
