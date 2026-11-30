import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";

/**
 * What an item is to the rules, as data (#911 wave 5b, #1305): nothing at run time reads an item's text, its name or a
 * conceptual key to learn its armour or its magic. `armor` is the mundane piece; `mechanics` is what the item does.
 * Edge-importable: type imports only, all relative.
 * Type aliases rather than interfaces: they are stored in jsonb columns, and only an alias is assignable to the generated `Json` type.
 */

export const ARMOR_CATEGORIES = ["light", "medium", "heavy"] as const;
export type ArmorCategory = (typeof ARMOR_CATEGORIES)[number];

/** Body armour: the base AC, and how much of the Dex modifier it lets through. */
export type ItemBodyArmor = {
  kind: "body";
  /** The proficiency category: what a `when.armor` asks about and what the paper doll wears. Never worked out from `dex`. */
  category: ArmorCategory;
  /** The AC before Dex. A magic bonus is not in it: it is an `ac_bonus` effect in `mechanics`. */
  base: number;
  /** "full": the whole modifier (light); "none": Dex does not apply (heavy); a number: no more than that (medium: 2). */
  dex: "full" | "none" | number;
  /** The Strength score the armour asks for; below it the wearer's speed drops by 10 ft. */
  strength?: number;
  /** Disadvantage on Dexterity (Stealth) checks while worn. */
  stealth_disadvantage?: true;
};

/** A shield: the AC it adds, in the Off hand slot. */
export type ItemShield = {
  kind: "shield";
  bonus: number;
};

export type ItemArmor = ItemBodyArmor | ItemShield;

/**
 * What an item does while the person holds it, in the engine's vocabulary. An effect holds only while the item is
 * equipped unless its `when.equipped` is `false` (an Ioun stone orbits you); `when.attuned: true` asks for attunement.
 */
export type ItemMechanics = {
  passive?: PassiveEffect[];
};
