import { computed, type ComputedRef, type MaybeRefOrGetter, toValue } from "vue";
import type { WeaponAmmoTag } from "@/rules/ammunition";
import { weaponMagicFor, type WeaponMagicFor } from "@/rules/items/carriedWeaponMagic";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";

/**
 * The magic of every weapon the character has equipped, by inventory row, so the combat tab reads one map rather than working
 * a weapon's bonuses out again for each button, damage panel and roll (#1359). The same numbers the runner's rows hold
 * (`pcAttackRowsOf`), read from the same rules.
 */
export function useEquippedWeaponMagic(
  weapons: MaybeRefOrGetter<readonly { inv: PartyInventoryItem; item: Item | null }[]>,
  ammoFor: (tag: WeaponAmmoTag) => PartyInventoryItem | null,
  itemOf: (inv: PartyInventoryItem) => Item | undefined,
): ComputedRef<Record<string, WeaponMagicFor>> {
  return computed(() => Object.fromEntries(toValue(weapons).map(({ inv, item }) => [inv.id, weaponMagicFor(inv, item, ammoFor, itemOf)])));
}
