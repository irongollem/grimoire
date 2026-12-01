import type { Item } from "../../types/item.types.ts";
import { weaponAmmoTag, weaponUsesChargesAsAmmo, type WeaponAmmoTag } from "../ammunition.ts";
import { NO_WEAPON_BONUSES, weaponMagicOf, withAmmunition, type HeldState, type WeaponBonuses } from "./weaponMagic.ts";

/**
 * The magic of one carried weapon (#1359), worked out once for every reader: the runner's and the server's rows (`pcAttackRowsOf`),
 * the combat tab and the printed sheet.
 */
export interface WeaponMagicFor {
  /** The weapon's own magic: a melee or thrown attack. */
  held: WeaponBonuses;
  /** The weapon's magic together with the piece it will fire next (a +1 arrow in a +1 bow is +2); the same as `held` for a weapon that fires nothing. */
  fired: WeaponBonuses;
}

/** None for a custom weapon with no catalogue item; the next piece's added for a weapon that draws ammunition. */
export function weaponMagicFor<Row extends HeldState>(
  inv: Row,
  item: Item | null,
  ammoFor: (tag: WeaponAmmoTag) => Row | null,
  itemOf: (inv: Row) => Item | undefined,
): WeaponMagicFor {
  if (item === null) return { held: NO_WEAPON_BONUSES, fired: NO_WEAPON_BONUSES };
  const held = weaponMagicOf(item, inv);
  // A self-charged weapon fires no piece; one that draws ammunition adds the magic of the piece it will draw.
  const tag = weaponUsesChargesAsAmmo(item) ? null : weaponAmmoTag(item);
  const piece = tag === null ? null : ammoFor(tag);
  const pieceItem = piece === null ? undefined : itemOf(piece);
  return { held, fired: piece === null ? held : withAmmunition(held, weaponMagicOf(pieceItem, piece)) };
}
