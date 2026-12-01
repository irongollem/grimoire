import type { Item } from "../../types/item.types.ts";
import type { WeaponExtraDamage, WeaponMagic } from "../../types/itemRules.types.ts";
import type { DamagePart } from "../../types/statBlock.types.ts";

/**
 * A weapon's own magic, as the attacks made with it read it (#1359): the one place `mechanics.weapon` becomes numbers, for the
 * sheet, the player's combat tab, the runner, the solo board and the fight server. Pure and edge-importable.
 */

/** The item as the magic is read from it. */
export type MagicWeaponItem = Pick<Item, "mechanics" | "requires_attunement">;
/** The bearer's own row of it: whether they know what it is and are attuned to it. */
export interface HeldState {
  is_identified: boolean;
  is_attuned: boolean;
}

/** What the magic of the weapon (and of the piece it fires) comes to for one attack. */
export interface WeaponBonuses {
  attack: number;
  damage: number;
  magical: boolean;
  /** 20 unless the weapon says lower. */
  critFrom: number;
  extra: readonly WeaponExtraDamage[];
}

export const NO_WEAPON_BONUSES: WeaponBonuses = { attack: 0, damage: 0, magical: false, critFrom: 20, extra: [] };

/**
 * The magic this bearer gets from the item: none while it is unidentified; while it requires attunement and they have none, only
 * that its damage is magical, which is what the weapon is and not a benefit it gives.
 */
export function weaponMagicOf(item: MagicWeaponItem | null | undefined, held: HeldState): WeaponBonuses {
  // Identification first: a player's projection of an unidentified item carries no `mechanics` at all.
  if (item === null || item === undefined || !held.is_identified) return NO_WEAPON_BONUSES;
  const magic: WeaponMagic | undefined = item.mechanics.weapon;
  if (magic === undefined) return NO_WEAPON_BONUSES;
  const magical = magic.magical === true;
  if (item.requires_attunement && !held.is_attuned) return { ...NO_WEAPON_BONUSES, magical };
  return {
    attack: magic.attack === undefined ? 0 : magic.attack,
    damage: magic.damage === undefined ? 0 : magic.damage,
    magical,
    critFrom: magic.crit_from === undefined ? 20 : magic.crit_from,
    extra: magic.extra === undefined ? [] : magic.extra,
  };
}

/** A launcher and the piece it fires: their bonuses add, either makes the damage magical, the wider critical range holds. */
export function withAmmunition(weapon: WeaponBonuses, piece: WeaponBonuses): WeaponBonuses {
  return {
    attack: weapon.attack + piece.attack,
    damage: weapon.damage + piece.damage,
    magical: weapon.magical || piece.magical,
    critFrom: Math.min(weapon.critFrom, piece.critFrom),
    extra: [...weapon.extra, ...piece.extra],
  };
}

/**
 * The extra damage that adds itself to a hit: not a choice of the wielder's, against this kind of creature (null: unknown, so a
 * limited one does not count), and with its natural 20 fallen. `ownType` is the weapon's, for an extra that names none.
 */
export function automaticExtra(extra: readonly WeaponExtraDamage[], hit: { targetKind: string | null; natural: number | null }, ownType: DamagePart["type"]): DamagePart[] {
  return extra.filter((e) => e.choice !== true && extraApplies(e, hit)).map((e) => ({ dice: e.dice, type: extraType(e, ownType) }));
}

/** The extras the wielder decides on (a Flame Tongue's command word) that could apply to this hit: offered as a tick, never added by themselves. */
export function choiceExtras(extra: readonly WeaponExtraDamage[], hit: { targetKind: string | null; natural: number | null }, ownType: DamagePart["type"]): { label: string; part: DamagePart }[] {
  return extra.filter((e) => e.choice === true && extraApplies(e, hit)).map((e) => ({ label: e.label, part: { dice: e.dice, type: extraType(e, ownType) } }));
}

function extraApplies(e: WeaponExtraDamage, hit: { targetKind: string | null; natural: number | null }): boolean {
  if (e.against !== undefined && !(hit.targetKind !== null && e.against.includes(hit.targetKind))) return false;
  if (e.not_against !== undefined && hit.targetKind !== null && e.not_against.includes(hit.targetKind)) return false;
  return e.on === undefined || hit.natural === 20;
}

function extraType(e: WeaponExtraDamage, ownType: DamagePart["type"]): DamagePart["type"] {
  return e.type === undefined ? ownType : e.type;
}
