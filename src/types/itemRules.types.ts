import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";
import type { DamageType } from "./damage.types.ts";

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

/** Damage a weapon adds to its own on a hit ("an extra 2d6 fire damage"). */
export type WeaponExtraDamage = {
  /** Shown on the damage roll ("Flames"). */
  label: string;
  /** Dice ("2d6", doubled on a critical hit) or a number ("14", never doubled). */
  dice: string;
  /** A damage type. Absent: the weapon's own. */
  type?: DamageType;
  /** Only against creatures of one of these types ("dragon"). Absent: any creature. */
  against?: string[];
  /** Not against creatures of these types ("construct"). A creature whose type is not known is not one of them. */
  not_against?: string[];
  /** Only when the attack's d20 fell on a 20 (Vicious Weapon), however it was made critical. */
  on?: "natural_20";
  /** The wielder decides or switches it on (a Flame Tongue's command word): offered, never added by itself. */
  choice?: true;
};

/**
 * What a weapon's magic does to the attacks made with it, and to nothing else the bearer does (#1359). An item that requires
 * attunement gives it only to someone attuned to it, as its row says (`requires_attunement`); an unidentified one gives none.
 * A piece of ammunition carries it too, for the attack it is fired with.
 */
export type WeaponMagic = {
  /** Added to the attack roll. */
  attack?: number;
  /** Added to the damage roll. */
  damage?: number;
  /** Its damage is magical: a resistance to nonmagical attacks does not count. Attunement does not decide this: it is what the weapon is. */
  magical?: true;
  /** The lowest natural roll that is a critical hit with it (19). */
  crit_from?: number;
  extra?: WeaponExtraDamage[];
};

/**
 * What an entry's magic does to the body armour it is made from (#1359): a mithral chain mail has no Strength requirement. Read when
 * the entry is held on a base (`heldItem`); an item with armour of its own says it in `armor`.
 */
export type ArmorMagic = {
  no_stealth_disadvantage?: true;
  no_strength?: true;
  /** Added to the Dexterity the armour lets through: heavy armour's none becomes 1, medium's 2 becomes 3. */
  dex?: number;
};

/**
 * What an item does while the person holds it, in the engine's vocabulary. A passive effect holds only while the item is
 * equipped unless its `when.equipped` is `false` (an Ioun stone orbits you); `when.attuned: true` asks for attunement.
 * `weapon` is about the attacks made with this item alone, so it is not among the bearer's passive effects.
 */
export type ItemMechanics = {
  passive?: PassiveEffect[];
  weapon?: WeaponMagic;
  armor?: ArmorMagic;
  /** The spells the item casts, each for a number of its charges (#1403). */
  spells?: ItemSpell[];
};

/** When spent charges come back. */
export const RECHARGE_TIMES = ["dawn", "dusk", "short_rest", "long_rest"] as const;
export type RechargeTime = (typeof RECHARGE_TIMES)[number];

/** How spent charges come back (#1403): `regain` is "all", a whole number ("3") or dice ("1d6+1"). */
export type ItemRecharge = {
  when: RechargeTime;
  regain: string;
  /** Rolling a 1 on the last charge spent destroys the item (the wand's "may crumble to dust"). */
  destroy_on_last?: true;
};

/** One spell an item casts: `spell_id` is a library spell id or a homebrew spell uuid, as text. */
export type ItemSpell = {
  spell_id: string;
  /** Charges one casting spends. */
  cost: number;
  /** The level it is cast at, when the item casts it above its own. */
  level?: number;
  /** Each charge spent beyond `cost` raises the cast level by one (from `level`, else the spell's own), to at most 9th: a Wand of Fireballs. */
  upcast?: true;
};

/** One base an entry comes on: the mundane library item it is made from, and the entry's picture on it. */
export type ItemBase = {
  /** A `library_items` id. */
  item: string;
  image_url?: string;
  focal_point?: { x: number; y: number };
};

/**
 * The bases an item entry comes on (#1359), listed one by one: the data says exactly what it goes on, and nothing matches names
 * or categories when it is read. An entry with bases has no armour, damage, properties or weight of its own.
 */
export type ItemBases = {
  /** How it is named on a base, with `{base}` for the base's name ("{base} of Wounding"). Absent: "Flame Tongue (Longsword)". */
  name?: string;
  items: ItemBase[];
};
