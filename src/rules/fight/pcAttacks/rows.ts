// The attacks a played character can make, as data: the weapon rules that were once built inside the browser's
// `usePcAttackRows`, now pure so the server (an edge function) resolves a party member's turn with the same rows the
// runner lists. Relative `.ts` imports only (`rules/edgeImportable.test.ts` holds that).

import { inventoryItemRef, type ItemRefColumns } from "../../../lib/itemRef.ts";
import type { Item } from "../../../types/item.types.ts";
import type { PartyInventoryItem } from "../../../types/inventory.types.ts";
import type { AbilityScores } from "../../../types/multiclass.types.ts";
import type { PartyMember } from "../../../types/party.types.ts";
import type { PcCustomAttackRow, PcMeleeAttackRow, PcRangedAttackRow, PcThrownAttackRow } from "../../../types/pcAttack.types.ts";
import { abilityMod } from "../../abilityScore.ts";
import { weaponAmmoTag, weaponUsesChargesAsAmmo, isRangedWeaponItem, type WeaponAmmoTag } from "../../ammunition.ts";
import { proficiencyBonusOf } from "../../proficiencyBonus.ts";
import { hasWeaponMastery } from "../../items/weaponMastery.ts";
import { isThrownWeapon } from "../../thrownWeapon.ts";
import { weaponMagicFor } from "../../items/carriedWeaponMagic.ts";
import { NO_WEAPON_BONUSES, weaponMagicOf } from "../../items/weaponMagic.ts";
import { weaponAbilityMod, weaponAttackMod, weaponDamageMod, weaponDamageType } from "../../weaponAttack.ts";
import type { RulesetKey } from "../../../types/ruleset.types.ts";
import { d20Subject } from "../../d20.ts";
import { resolveOffhandAbilityDamage } from "../../../systems/dnd5e/engine/resolve.ts";
import type { EngineFeature } from "../../../systems/dnd5e/engine/subject.types.ts";

/** The member fields the weapon rules read; a server sheet row fits (it holds no level or custom attacks). */
export type PcAttackMember = Pick<PartyMember, "proficiency_bonus"> & {
  /** Levels spent on classes (the sum of the class rows): what the proficiency bonus falls back on. */
  levels_spent?: number;
  /** Absent for a sheet row that carries none: the member then has no custom attacks. */
  custom_attacks?: PartyMember["custom_attacks"];
  /** The weapons (item ids) the member has mastery with, 2024 only. Absent for a sheet row that carries none: no mastery is then known. */
  weapon_masteries?: readonly string[];
  /** The member's edition; absent when the caller does not know it. */
  ruleset?: RulesetKey;
};

/** A carried inventory row: what the rules read of it. */
export type PcCarriedRow = Pick<PartyInventoryItem, "id" | "name" | "slot" | "is_identified" | "is_attuned"> & ItemRefColumns;

export interface CarriedWeapon {
  /** The party inventory row. */
  id: string;
  name: string;
}

export interface PcAttackRowsInput {
  member: PcAttackMember;
  /** The scores in effect (`characterScores`: what the gear and features set or raise, a Wild Shape form's over them): the Strength and Dexterity every attack and damage modifier reads. */
  scores: Pick<AbilityScores, "str" | "dex">;
  /** The inventory rows this member carries (held and not). */
  inventory: readonly PcCarriedRow[];
  /** The item a carried row points at, through its campaign or library id; undefined when it cannot be resolved. */
  itemOf: (inv: PcCarriedRow) => Item | undefined;
  /** The stack a shot of this kind draws from (`availableAmmoFor`): a magic piece adds its own magic to the attack it is fired with. */
  ammoFor: (tag: WeaponAmmoTag) => PcCarriedRow | null;
  /** Defaults to the member's proficiency bonus. */
  profBonus?: number;
  /** Defaults to the 5e ability modifier. */
  abilityMod?: (score: number) => number;
  /** The member holds a feature that lets the off-hand attack add the ability modifier to its damage (Two-Weapon Fighting, `offhand_damage`). */
  offhandAbilityDamage?: boolean;
}

export interface PcAttackRowGroups {
  melee: PcMeleeAttackRow[];
  ranged: PcRangedAttackRow[];
  thrown: PcThrownAttackRow[];
  custom: PcCustomAttackRow[];
  /** Weapons the member carries but does not hold (pack, belt, stored): the ones a turn's free interaction can draw. */
  carriedWeapons: CarriedWeapon[];
}

/**
 * A weapon's range from the text its item carries ("80/320 ft.", "150/600", "30 ft."): the normal range and, when
 * written, the long one. Null when the text names no distance, so no long range is ever claimed from it.
 */
export function parseWeaponRange(text: string | null | undefined): { normal: number; long?: number } | null {
  if (!text) return null;
  const pair = /(\d+)\s*\/\s*(\d+)/.exec(text);
  if (pair) return { normal: Number(pair[1]), long: Number(pair[2]) };
  const single = /(\d+)\s*(?:ft|feet)/i.exec(text);
  return single ? { normal: Number(single[1]) } : null;
}

const signed = (n: number) => `${n >= 0 ? "+" : ""}${n}`;

/**
 * Whether the character adds its ability modifier to the damage of the off-hand attack (the Two-Weapon Fighting style, an `offhand_damage` effect of a
 * feature it holds), asked of the engine like every other number. The caller hands it to `pcAttackRowsOf` as `offhandAbilityDamage`.
 */
export function offhandAbilityDamageOf(features: readonly EngineFeature[], ruleset: RulesetKey): boolean {
  return resolveOffhandAbilityDamage(d20Subject({ conditions: [], features }), { ruleset }).value;
}

/** A light melee weapon: the kind two-weapon fighting is made with. */
const isLightMelee = (item: Item): boolean => item.item_type === "weapon" && item.properties.includes("light") && !isRangedWeaponItem(item) && !weaponUsesChargesAsAmmo(item);

const isHeld = (inv: PcCarriedRow) => ["main_hand", "off_hand"].includes(inv.slot ?? "");

/** The attacks a party member can make right now, from what they hold. */
export function pcAttackRowsOf(input: PcAttackRowsInput): PcAttackRowGroups {
  const { member, inventory, scores: held } = input;
  const mod = input.abilityMod ?? abilityMod;
  const prof = input.profBonus ?? proficiencyBonusOf(member);

  // A carried row points at its item by a campaign item's id or by a library item's (`inventoryItemRef`). Looking it
  // up by the campaign id alone left a rapier from the library out of its bearer's attacks altogether: the
  // character could only punch.
  const heldItem = (inv: PcCarriedRow): Item | undefined => (inventoryItemRef(inv) === null ? undefined : input.itemOf(inv));

  const heldInventory = inventory.filter(isHeld);

  // The same weapon test the attack rows use (`item_type === "weapon"` on the resolved item); a row the item lookup
  // cannot resolve is not offered, since nothing says it is a weapon.
  const carriedWeapons: CarriedWeapon[] = inventory
    .filter((inv) => !isHeld(inv) && heldItem(inv)?.item_type === "weapon")
    .map((inv) => ({ id: inv.id, name: inv.name }));

  // What the other hand holds, for the grip of every weapon row. A custom-named item (no item behind it) in a weapon hand counts
  // as an improvised weapon, as the combat tab has always treated it; a shield is not a weapon; an item the lookup cannot
  // resolve is not known to be one.
  const otherHandOf = (inv: PcCarriedRow): PcCarriedRow | undefined => heldInventory.find((h) => h.id !== inv.id && h.slot !== inv.slot);
  const isWeaponHeld = (inv: PcCarriedRow): boolean => (inventoryItemRef(inv) === null ? true : heldItem(inv)?.item_type === "weapon");
  const grip = (inv: PcCarriedRow, item: Item | undefined) => {
    const other = otherHandOf(inv);
    return {
      hands: (item !== undefined && item.properties.includes("two-handed") ? 2 : 1) as 1 | 2,
      otherWeapon: other !== undefined && isWeaponHeld(other),
      otherHandEmpty: other === undefined,
    };
  };
  const anyWeaponHeld = heldInventory.some(isWeaponHeld);

  const melee = (): PcMeleeAttackRow[] => {
    const strMod = mod(held.str);
    const dexMod = mod(held.dex);
    const bestMod = Math.max(strMod, dexMod);
    const unarmedDmg = 1 + strMod;
    const impDice = `1d4${signed(bestMod)}`;
    const scores = { str: held.str, dex: held.dex, proficiencyBonus: prof };
    // Equipped melee weapons, built like the ranged and thrown rows from the shared weapon math.
    const weapons = heldInventory.flatMap((inv): PcMeleeAttackRow[] => {
      const item = heldItem(inv);
      const { hands, otherWeapon, otherHandEmpty } = grip(inv, item);
      if (inventoryItemRef(inv) === null) {
        // A custom-named item in a weapon hand with nothing behind it rolls as an improvised weapon, as the player's combat tab
        // always showed it: 1d4, the better of Strength and Dexterity, proficient because it is held.
        const customMod = Math.max(strMod, dexMod);
        const damageDice = `1d4${signed(customMod)}`;
        return [{
          kind: "melee",
          key: `melee:${inv.id}`,
          baseDice: "1d4",
          modifier: customMod,
          shape: { kind: "weapon", melee: true, ranged: false, finesse: false, usesStrength: strMod >= dexMod, hands: 1, otherWeapon },
          magic: NO_WEAPON_BONUSES,
          damageType: "bludgeoning",
          name: inv.name,
          attackBonus: customMod + prof,
          damageDice,
          damageFixed: null,
          description: `Melee attack. Hit: ${damageDice} bludgeoning damage.`,
          ammoTag: null,
          weaponInvId: inv.id,
        }];
      }
      if (!item || item.item_type !== "weapon" || isRangedWeaponItem(item) || weaponUsesChargesAsAmmo(item)) return [];
      const magic = weaponMagicOf(item, inv);
      const props = item.properties;
      const usesStrength = props.includes("finesse") ? strMod >= dexMod : true;
      const finesse = props.includes("finesse");
      const abilityOfWeapon = weaponAbilityMod(item, scores);
      const rowOf = (key: string, name: string, base: string, modifier: number, grips: { hands: 1 | 2; otherWeapon: boolean }, description: string, flags: Pick<PcMeleeAttackRow, "bonusAction" | "offHand"> = {}): PcMeleeAttackRow => {
        const damageDice = `${base}${signed(modifier)}`;
        return {
          kind: "melee",
          key,
          baseDice: base,
          modifier,
          shape: { kind: "weapon", melee: true, ranged: false, finesse, usesStrength, hands: grips.hands, otherWeapon: grips.otherWeapon },
          magic,
          damageType: weaponDamageType(item),
          name,
          attackBonus: weaponAttackMod(item, scores, magic),
          damageDice,
          damageFixed: null,
          description: description.replace("{dice}", damageDice).replace("{type}", weaponDamageType(item)),
          ammoTag: null,
          weaponInvId: inv.id,
          ...flags,
        };
      };
      const dmgMod = weaponDamageMod(item, scores, magic);
      const base = item.damage_rolls?.[0]?.dice ?? "1d4";
      const rows: PcMeleeAttackRow[] = [
        rowOf(`melee:${inv.id}`, inv.name, base, dmgMod, { hands, otherWeapon }, "Melee attack. Hit: {dice} {type} damage."),
      ];
      // RULE versatile (PHB 2014 "Weapons: Versatile"; PHB 2024 "Versatile"): a versatile weapon "can be used with one or two hands", and "a damage value
      // in parentheses appears with the property: the damage when the weapon is used with two hands". It takes both hands, so only a free other hand offers it.
      if (props.includes("versatile") && !props.includes("two-handed") && item.versatile_damage && otherHandEmpty) {
        rows.push(rowOf(`melee:${inv.id}:two`, `${inv.name} (two hands)`, item.versatile_damage, dmgMod, { hands: 2, otherWeapon: false }, "Melee attack, two hands. Hit: {dice} {type} damage."));
      }
      // RULE two-weapon fighting (PHB 2014 "Two-Weapon Fighting"; PHB 2024 "Light" property): when you take the Attack action and attack with a light melee weapon
      // you are holding in one hand, you can attack with a different light melee weapon held in the other hand as a bonus action, and you do not add your
      // ability modifier to that attack's damage unless it is negative (the fighting style gives it back). The plain row of the off-hand weapon stays: it can be the main attack.
      const main = heldInventory.find((h) => h.slot === "main_hand");
      const mainItem = main === undefined ? undefined : heldItem(main);
      if (inv.slot === "off_hand" && main !== undefined && mainItem !== undefined && isLightMelee(mainItem) && isLightMelee(item)) {
        const offMod = (input.offhandAbilityDamage === true ? abilityOfWeapon : Math.min(0, abilityOfWeapon)) + magic.damage;
        // PHB 2024 "Nick" mastery: the extra attack of the Light property is part of the Attack action instead of a bonus action. Known only where the member
        // has mastery with the weapon (2024, `weapon_masteries`).
        const nick = member.ruleset === "2024" && item.mastery === "nick" && hasWeaponMastery(member.weapon_masteries ?? [], item.id);
        rows.push(rowOf(
          `melee:${inv.id}:offhand`,
          `${inv.name} (off hand)`,
          base,
          offMod,
          { hands: 1, otherWeapon: true },
          nick
            ? "Melee attack, off hand. Part of the Attack action (Nick). Hit: {dice} {type} damage."
            : "Melee attack, off hand. Bonus action after the Attack action. Hit: {dice} {type} damage.",
          nick ? { offHand: true } : { bonusAction: true, offHand: true },
        ));
      }
      return rows;
    });
    return [
      ...weapons,
      {
        kind: "melee",
        key: "unarmed",
        baseDice: null,
        modifier: 0,
        // The picker works out the damage itself (1 + Strength, or the Martial Arts die).
        shape: { kind: "unarmed" },
        magic: NO_WEAPON_BONUSES,
        damageType: "bludgeoning",
        name: "Unarmed Strike",
        attackBonus: strMod + prof,
        damageDice: null,
        damageFixed: `${unarmedDmg} bludgeoning`,
        description: `Melee attack. Proficient. Hit: ${unarmedDmg} bludgeoning damage.`,
        ammoTag: null,
        weaponInvId: null,
      },
      {
        kind: "melee",
        key: "improvised",
        baseDice: "1d4",
        modifier: bestMod,
        shape: { kind: "weapon", melee: true, finesse: false, ranged: false, usesStrength: strMod >= dexMod, hands: 1, otherWeapon: anyWeaponHeld },
        magic: NO_WEAPON_BONUSES,
        damageType: "damage",
        name: "Improvised Weapon",
        attackBonus: bestMod,
        damageDice: impDice,
        damageFixed: null,
        description: `Melee or ranged attack. No proficiency bonus. Hit: ${impDice} damage (type varies).`,
        ammoTag: null,
        weaponInvId: null,
      },
    ];
  };

  const ranged = (): PcRangedAttackRow[] => {
    const dexMod = mod(held.dex);
    const strMod = mod(held.str);
    return heldInventory.flatMap((inv): PcRangedAttackRow[] => {
      const item = heldItem(inv);
      if (!item) return [];
      const isSelfCharged = weaponUsesChargesAsAmmo(item);
      const ammoTag = isSelfCharged ? null : weaponAmmoTag(item);
      if (!item.properties.includes("ammunition") && !isSelfCharged && !ammoTag) return [];
      const usesStr = item.properties.includes("finesse") && strMod > dexMod;
      const magic = weaponMagicFor(inv, item, input.ammoFor, heldItem).fired;
      const atkMod = (usesStr ? strMod : dexMod) + prof + magic.attack;
      const dmgMod = (usesStr ? strMod : dexMod) + magic.damage;
      let damageDice: string | null = null;
      if (item.damage_rolls?.length) {
        damageDice = `${item.damage_rolls[0].dice}${signed(dmgMod)}`;
      }
      const rangeStr = item.weapon_range ? ` (${item.weapon_range})` : "";
      return [{
        kind: "ranged",
        key: inv.id,
        baseDice: item.damage_rolls?.[0]?.dice ?? null,
        modifier: dmgMod,
        shape: {
          kind: "weapon", melee: false, ranged: true,
          finesse: item.properties.includes("finesse"),
          usesStrength: usesStr,
          hands: grip(inv, item).hands,
          otherWeapon: grip(inv, item).otherWeapon,
        },
        magic,
        damageType: item.damage_rolls?.[0]?.type ?? "damage",
        name: item.name,
        attackBonus: atkMod,
        damageDice,
        damageFixed: null,
        description: `Ranged attack${rangeStr}. Hit: ${damageDice ?? "see item"} ${item.damage_rolls?.[0]?.type ?? "damage"}.`,
        ammoTag,
        range: parseWeaponRange(item.weapon_range),
        weaponInvId: inv.id,
      }];
    });
  };

  // Thrown weapons (javelin, dagger, handaxe, spear) can be hurled at range. The STR-unless-finesse math comes
  // from the shared weaponAttack lib so it matches the player combat tab exactly.
  const thrown = (): PcThrownAttackRow[] => {
    const scores = { str: held.str, dex: held.dex, proficiencyBonus: prof };
    const strMod = mod(held.str);
    const dexMod = mod(held.dex);
    return heldInventory.flatMap((inv): PcThrownAttackRow[] => {
      const item = heldItem(inv) ?? null;
      if (!isThrownWeapon(inv.name, item)) return [];
      const magic = weaponMagicOf(item, inv);
      const dmgMod = weaponDamageMod(item, scores, magic);
      const base = item?.damage_rolls?.[0]?.dice ?? "1d4";
      const damageDice = `${base}${signed(dmgMod)}`;
      const isRanged = item !== null && isRangedWeaponItem(item);
      const props = item?.properties ?? [];
      // Mirrors weaponAbilityMod: ammunition is Dexterity, finesse takes the better score.
      const usesStrength = props.includes("ammunition") ? false : props.includes("finesse") || item === null ? strMod >= dexMod : true;
      return [{
        kind: "thrown",
        key: inv.id,
        baseDice: base,
        modifier: dmgMod,
        shape: { kind: "weapon", melee: !isRanged, ranged: isRanged, finesse: props.includes("finesse"), usesStrength, hands: grip(inv, item ?? undefined).hands, otherWeapon: grip(inv, item ?? undefined).otherWeapon },
        magic,
        damageType: weaponDamageType(item),
        name: inv.name,
        attackBonus: weaponAttackMod(item, scores, magic),
        damageDice,
        damageFixed: null,
        description: "Thrown attack. The weapon lands on the ground, recoverable from chat.",
        ammoTag: null,
        range: parseWeaponRange(item?.weapon_range),
        weaponInvId: inv.id,
      }];
    });
  };

  const custom = (): PcCustomAttackRow[] =>
    (member.custom_attacks === undefined ? [] : member.custom_attacks).map((atk): PcCustomAttackRow => ({
      kind: "custom",
      key: atk.id,
      baseDice: null,
      modifier: 0,
      shape: null,
      magic: NO_WEAPON_BONUSES,
      damageType: "damage",
      name: atk.name,
      attackBonus: atk.attack_bonus ?? null,
      damageDice: null,
      damageFixed: null,
      customDamage: atk.damage,
      customDamageType: atk.damage_type,
      description: "Custom attack.",
      ammoTag: null,
      weaponInvId: null,
    }));


  return { melee: melee(), ranged: ranged(), thrown: thrown(), custom: custom(), carriedWeapons };
}
