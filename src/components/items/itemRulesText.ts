import { describePassive } from "@/components/features/mechanics/passiveKinds";
import { isUuid } from "@/lib/library/contentIdentity";
import type { Item } from "@/types/item.types";
import type { WeaponMagic } from "@/types/itemRules.types";

/**
 * What an item sheet says of an item's rules (#911 wave 5b), written from its `armor` and `mechanics` and nothing else: the
 * effects as lines, and the note a body armour that has no armour yet gets. Nothing reads the item's text or name.
 */

/** Each effect the item holds, in words. An item whose `mechanics` the viewer was not given (a player's projection of an unidentified item) has none. */
export function itemEffectLines(item: Pick<Item, "mechanics">): string[] {
  const passive = item.mechanics?.passive;
  return [...(passive === undefined ? [] : passive.map(describePassive)), ...weaponMagicLines(item.mechanics?.weapon)];
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const SAME_PLURAL = new Set(["fey", "undead"]);
const pluralOf = (kind: string) => (SAME_PLURAL.has(kind) ? kind : kind === "monstrosity" ? "monstrosities" : `${kind}s`);

/** A weapon's own magic in words: bonuses to its attacks and damage, magical damage, a wider critical range, extra damage. */
function weaponMagicLines(weapon: WeaponMagic | undefined): string[] {
  if (weapon === undefined) return [];
  const lines: string[] = [];
  const { attack, damage } = weapon;
  const hasAttack = attack !== undefined && attack !== 0;
  const hasDamage = damage !== undefined && damage !== 0;
  if (hasAttack && hasDamage && attack === damage) lines.push(`${signed(attack)} to attack and damage rolls`);
  else {
    if (hasAttack) lines.push(`${signed(attack)} to attack rolls`);
    if (hasDamage) lines.push(`${signed(damage)} to damage rolls`);
  }
  if (weapon.magical === true) lines.push("Magical damage");
  if (weapon.crit_from !== undefined && weapon.crit_from < 20) {
    lines.push(`Critical hit on ${weapon.crit_from === 19 ? "19 or 20" : `${weapon.crit_from} to 20`}`);
  }
  for (const e of weapon.extra ?? []) {
    const against = e.against === undefined ? "" : ` against ${e.against.map(pluralOf).join(" or ")}`;
    const when = e.on === "natural_20" ? " on a natural 20" : e.choice === true ? " (when you choose)" : "";
    lines.push(`${e.label}: ${e.dice}${e.type === undefined ? "" : ` ${e.type}`} damage${against}${when}`);
  }
  return lines;
}

/**
 * The line a body armour without `armor` shows in place of its armor class: a library row cannot be edited, so it is told to
 * pick a typed version or customise it; an own row, to choose its armour type. Nothing for a viewer who cannot change it
 * (`canEdit` false) and nothing for anything that is not body armour.
 */
export function missingArmorNote(item: Pick<Item, "id" | "item_type" | "armor">, canEdit: boolean): string | null {
  if (item.item_type !== "armor" || item.armor !== null || !canEdit) return null;
  return isUuid(item.id) ? "Choose its armor type." : "Pick a typed version, or customise it.";
}
