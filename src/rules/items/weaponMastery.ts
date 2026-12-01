// Weapon mastery is by KIND of weapon (PHB 2024 "Weapon Mastery": "mastery properties of two kinds of weapons of your choice"), stored as the item id of the
// mundane kind in `party_members.weapon_masteries`. A held item may be an entry on a base (`entry@base`, `lib/itemRef.ts`: a Flame Tongue on a longsword),
// whose own id is never in the list; its kind is its base. Pure and edge-importable (relative `.ts` imports only).

import { splitItemRef } from "../../lib/itemRef.ts";

/** The id a mastery of this item's kind is stored under: its base when it is an entry on one, else its own id. */
export function masteryIdOf(itemId: string): string {
  const { entryId, baseId } = splitItemRef(itemId);
  return baseId === null ? entryId : baseId;
}

/** Whether the list holds a mastery for the kind of weapon this item is: the id itself, or its base's. */
export function hasWeaponMastery(masteries: Iterable<string>, itemId: string): boolean {
  const own = splitItemRef(itemId).entryId;
  const kind = masteryIdOf(itemId);
  for (const stored of masteries) if (stored === itemId || stored === own || stored === kind) return true;
  return false;
}

/** The list after the kind of this item's weapon is chosen or given up: choosing stores the kind's id, giving up removes whichever of the item's ids is stored. */
export function withWeaponMastery(masteries: readonly string[], itemId: string, on: boolean): string[] {
  const ids = new Set([itemId, splitItemRef(itemId).entryId, masteryIdOf(itemId)]);
  const rest = masteries.filter((m) => !ids.has(m));
  return on ? [...rest, masteryIdOf(itemId)] : rest;
}
