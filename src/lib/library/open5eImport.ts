import { correctedItemText } from "./open5eErrata.ts";
import {
  fetchAllFromDocuments,
  fetchOpen5eDocumentRefs,
  fetchSupported5eDocumentKeys,
  licenseForDocumentKey,
  rulesetForDocument,
  slugifyKey,
} from "@/lib/library/open5eApi";
import type { Open5eDocumentRef } from "@/lib/library/open5eApi";
import type { ItemArmor, ItemMechanics } from "@/types/itemRules.types";
import type { ItemInsert, ItemType, ItemRarity, WeaponProperty, WeaponMasteryProperty } from "@/types/item.types";
import { deriveWornSlot } from "@/lib/inventory/wornSlot";
import { baseGearCost, baseGearWeight } from "@/lib/library/baseGear";
import { WEAPON_PROPERTIES, WEAPON_MASTERY_PROPERTIES } from "@/types/item.types";
import type { AmmoTag } from "@/rules/ammunition";

interface Open5eV2Weapon {
  key: string;
  name: string;
  document: Open5eDocumentRef;
  properties: Array<{ property: { name: string; type?: string | null }; detail: string | null }>;
  damage_type: { name: string; key: string } | null;
  damage_dice: string;
  range: number;
  long_range: number;
  is_simple: boolean;
  is_improvised: boolean;
}

/**
 * The base weapon `/v2/magicitems/` embeds in a magic weapon. Open5e trims it:
 * no `range`, no `long_range`, no `document` (verified against the live API).
 * Reading `range` off it is what left every magic weapon rangeless, so the
 * type does not offer it; the range comes from the base weapon its `key` names.
 */
type Open5eV2EmbeddedWeapon = Omit<Open5eV2Weapon, "range" | "long_range" | "document">;

interface Open5eV2Armor {
  key: string;
  name: string;
  document: Open5eDocumentRef;
  ac_display: string;
  category: string;
  /** The structured armour Open5e serves beside `ac_display`: the base, whether Dex applies, its cap, the Strength it asks and Stealth. */
  ac_base: number | null;
  ac_add_dexmod: boolean | null;
  ac_cap_dexmod: number | null;
  grants_stealth_disadvantage: boolean;
  strength_score_required: number | null;
}

interface Open5eV2MagicItem {
  key: string;
  name: string;
  desc: string;
  category: { name: string; key: string };
  rarity: { name: string; key: string };
  weapon: Open5eV2EmbeddedWeapon | null;
  armor: Open5eV2Armor | null;
  weight: string | null;
  cost: string | null;
  requires_attunement: boolean;
  attunement_detail: string | null;
  document: Open5eDocumentRef;
}

function metadata(
  record: { key: string; name: string; document: Open5eDocumentRef },
  documentMetadata?: ReadonlyMap<string, Open5eDocumentRef>,
) {
  return {
    ruleset: rulesetForDocument(record.document),
    conceptual_key: slugifyKey(record.name),
    source_document_key: record.document.key,
    source_record_key: record.key,
    source_revision: record.document.name,
    source_license: licenseForDocumentKey(documentMetadata, record.document.key),
    provenance: {
      provider: "open5e-v2",
      document: {
        key: record.document.key,
        publisher: record.document.publisher ?? null,
        gamesystem: record.document.gamesystem ?? null,
        permalink: record.document.permalink ?? null,
      },
    },
  };
}

function mapRarity(raw: string): ItemRarity {
  const value = raw.toLowerCase().trim().replace(/\s+/g, "_");
  const valid: ItemRarity[] = ["mundane", "common", "uncommon", "rare", "very_rare", "legendary", "artifact"];
  return valid.includes(value as ItemRarity) ? value as ItemRarity : "common";
}

/**
 * A shield, told by name where Open5e's category cannot be trusted (#956). The
 * 2024 SRD's mundane Shield comes back from `/v2/armor/` with category `heavy`,
 * and its magic shields (Animated Shield, Shield (+1), ...) from
 * `/v2/magicitems/` with category `Armor`, so a category-only test files every
 * one of them as body armor: no shield bonus, and an equipped Shield read as
 * armor with base AC 2. Whole word only, so "Brooch of Shielding" stays wondrous.
 */
function isShieldName(name: string): boolean {
  return /\bshield\b/i.test(name);
}

/** The 2024 SRD files its magic ammunition under a `Weapon` category with no weapon on it, so the name decides. */
function isAmmunitionName(name: string): boolean {
  return /\bammunition\b|\bphase arrow\b/i.test(name);
}

/**
 * The weapons a piece of ammunition can be loaded into, as the tags a stack is matched by, read from its name once, here.
 * "Ammunition" names no kind and fits every one. Empty when the name says neither: the tags are then set by hand, which a
 * re-import keeps (`ITEM_OWNED_FIELDS`).
 */
export function ammunitionTags(name: string): AmmoTag[] {
  if (/\b(arrows?)\b/i.test(name)) return ["arrow"];
  if (/\b(bolts?)\b/i.test(name)) return ["bolt"];
  if (/\b(bullets?|sling stones?)\b/i.test(name)) return ["bullet"];
  if (/\b(needles?)\b/i.test(name)) return ["needle"];
  return /\bammunition\b/i.test(name) ? ["arrow", "bolt", "bullet", "needle", "firearm-bullet"] : [];
}

/** The ammunition a launcher fires, read from its name once, here: a bow shoots arrows, a crossbow bolts, a sling bullets, a blowgun needles. Null when the name says none of them. */
export function launcherAmmoTag(name: string): AmmoTag | null {
  // The same rule as migration 20261202093540, which tagged the stored launchers: any "bow" that is not a crossbow.
  if (/crossbow/i.test(name)) return "bolt";
  if (/bow/i.test(name)) return "arrow";
  if (/sling/i.test(name)) return "bullet";
  if (/blowgun/i.test(name)) return "needle";
  return null;
}

const AMMO_OR_FIREARM_TAGS: readonly string[] = ["arrow", "bolt", "bullet", "needle", "dart", "firearm-bullet", "firearm"];

/**
 * The tags of a weapon that has the `ammunition` property: they gain the launcher's ammo tag (`launcherAmmoTag`) when they carry none,
 * because `weaponAmmoTag` no longer reads names. A tag already there, by hand or by import, is kept as it is; so is a weapon that
 * has no such property.
 */
export function withLauncherAmmoTag(tags: readonly string[], properties: readonly string[], name: string): string[] {
  if (!properties.includes("ammunition") || tags.some((t) => AMMO_OR_FIREARM_TAGS.includes(t))) return [...tags];
  const tag = launcherAmmoTag(name);
  return tag === null ? [...tags] : [...tags, tag];
}

/** A day's food for one traveller by its name: "Rations", "Rations (1 day)". The words are read once, when the item is made (`is_ration`, #1305). */
export function isRationName(name: string): boolean {
  return /^\s*rations\b/i.test(name);
}

function magicItemType(category: string, name: string): ItemType {
  const value = category.toLowerCase();
  // The 2014 SRD files its magic shields under a `Shield` category of their own.
  if (value.includes("shield") || (value.includes("armor") && isShieldName(name))) return "shield";
  if (value.includes("ammunition") || isAmmunitionName(name)) return "ammunition";
  if (value.includes("armor")) return "armor";
  if (value.includes("weapon")) return "weapon";
  if (value.includes("ring")) return "ring";
  if (value.includes("rod")) return "rod";
  if (value.includes("staff")) return "staff";
  if (value.includes("wand")) return "wand";
  if (value.includes("potion")) return "potion";
  if (value.includes("scroll")) return "scroll";
  return "wondrous_item";
}

/**
 * The `armor` an Open5e armour record is, read from its structured fields (`ac_base`, `ac_add_dexmod`, `ac_cap_dexmod`,
 * `strength_score_required`, `grants_stealth_disadvantage`), never from `ac_display` prose (#911 wave 5b). Null when the
 * record has no base (Open5e leaves it out for armour it describes only in text): the armour is then entered by hand, and a
 * re-import leaves what was entered (`mergeImportedItem`). The category is Open5e's own; a shield is a shield by `isShield`.
 */
export function armorFromOpen5e(record: Open5eV2Armor, isShield: boolean): ItemArmor | null {
  if (record.ac_base === null) return null;
  if (isShield) return { kind: "shield", bonus: record.ac_base };
  const category = record.category.toLowerCase();
  if (category !== "light" && category !== "medium" && category !== "heavy") return null;
  return {
    kind: "body",
    category,
    base: record.ac_base,
    dex: record.ac_add_dexmod !== true ? "none" : record.ac_cap_dexmod === null ? "full" : record.ac_cap_dexmod,
    ...(record.strength_score_required === null ? {} : { strength: record.strength_score_required }),
    ...(record.grants_stealth_disadvantage ? { stealth_disadvantage: true as const } : {}),
  };
}

/**
 * What a "+N" armour or shield does on top of the armour it wraps: Open5e embeds the base armour and gives no bonus
 * field, so the bonus is read from the name, the only place it is stated (#956), and written as an `ac_bonus` effect that
 * holds while the item is equipped. Nothing for an item with no `+N`.
 */
export function magicArmorMechanics(name: string): ItemMechanics {
  const bonus = name.match(/\+\s*(\d)\b/);
  if (!bonus) return {};
  return { passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: Number(bonus[1]) }] }] };
}

/**
 * What a magic weapon's own magic is, read from the name, the only place Open5e states a "+N" (#1359): `+N` to its attacks and
 * damage, which are magical. A magic weapon with no bonus in its name still deals magical damage. Every other effect of a magic
 * weapon is prose the importer does not read (a hand-filled `mechanics` is protected on re-import, see importBaseline).
 */
export function magicWeaponMechanics(name: string): ItemMechanics {
  const bonus = name.match(/\+\s*(\d)\b/);
  return { weapon: bonus ? { attack: Number(bonus[1]), damage: Number(bonus[1]), magical: true } : { magical: true } };
}

/** A "+N" piece of ammunition: the bonus on the attack it is fired with, and magical damage. Plain magic ammunition states nothing here. */
export function magicAmmunitionMechanics(name: string): ItemMechanics {
  const bonus = name.match(/\+\s*(\d)\b/);
  return bonus ? { weapon: { attack: Number(bonus[1]), damage: Number(bonus[1]), magical: true } } : {};
}

function weaponProperties(record: Open5eV2EmbeddedWeapon): WeaponProperty[] {
  const allowed = new Set<string>(WEAPON_PROPERTIES);
  return record.properties
    .filter(entry => entry.property.type !== "Mastery")
    .map(entry => entry.property.name.toLowerCase().replace(/\s+/g, "-"))
    .filter(value => allowed.has(value)) as WeaponProperty[];
}

/** Extracts the single 2024 PHB mastery property (Open5e `property.type === "Mastery"`), if any. */
function weaponMastery(record: Open5eV2EmbeddedWeapon): WeaponMasteryProperty | null {
  const allowed = new Set<string>(WEAPON_MASTERY_PROPERTIES);
  const entry = record.properties.find(p => p.property.type === "Mastery");
  if (!entry) return null;
  const value = entry.property.name.toLowerCase().replace(/\s+/g, "-");
  return allowed.has(value) ? (value as WeaponMasteryProperty) : null;
}

function versatileDamage(record: Open5eV2EmbeddedWeapon): string | null {
  return record.properties.find(entry => entry.property.name.toLowerCase() === "versatile")?.detail ?? null;
}

function weaponRange(record: Open5eV2Weapon): string | null {
  return record.range > 0 ? `${record.range}/${record.long_range} ft.` : null;
}

/**
 * The two thrown weapons the rules file under Ranged rather than Melee. Open5e
 * v2 gives a weapon no melee/ranged category, and a range alone does not
 * decide it: a dagger has 20/60 exactly like a dart, and is a melee weapon.
 */
const RANGED_THROWN_WEAPONS = new Set(["dart", "net"]);

function isRangedWeapon(record: Open5eV2Weapon): boolean {
  const names = record.properties.map(entry => entry.property.name.toLowerCase());
  return names.includes("ammunition") || RANGED_THROWN_WEAPONS.has(slugifyKey(record.name));
}

function baseItem(
  record: { key: string; name: string; document: Open5eDocumentRef },
  documentMetadata?: ReadonlyMap<string, Open5eDocumentRef>,
) {
  return {
    ...metadata(record, documentMetadata),
    name: record.name,
    source: record.document.key,
    source_title: record.document.display_name || record.document.name,
    source_url: record.document.permalink ?? null,
    tags: [] as string[],
    image_url: null,
    curse_description: null,
    is_arcane_focus: false,
  };
}

export function mapOpen5eV2Weapon(
  record: Open5eV2Weapon,
  documentMetadata?: ReadonlyMap<string, Open5eDocumentRef>,
): ItemInsert {
  return {
    ...baseItem(record, documentMetadata),
    item_type: "weapon",
    subtype: `${record.is_simple ? "Simple" : "Martial"} ${isRangedWeapon(record) ? "Ranged" : "Melee"} Weapons`,
    rarity: "mundane",
    requires_attunement: false,
    attunement_requirements: null,
    weight: baseGearWeight(record.name, rulesetForDocument(record.document)),
    cost: baseGearCost(record.name),
    damage_rolls: record.damage_dice && record.damage_type
      ? [{ dice: record.damage_dice, type: record.damage_type.name.toLowerCase() }]
      : null,
    armor: null,
    mechanics: {},
    properties: weaponProperties(record),
    tags: withLauncherAmmoTag([], weaponProperties(record), record.name),
    mastery: weaponMastery(record),
    charges: null,
    recharge: null,
    spell_ids: [],
    weapon_range: weaponRange(record),
    versatile_damage: versatileDamage(record),
    description: "",
  };
}

export function mapOpen5eV2Armor(
  record: Open5eV2Armor,
  documentMetadata?: ReadonlyMap<string, Open5eDocumentRef>,
): ItemInsert {
  return {
    ...baseItem(record, documentMetadata),
    item_type: record.category.toLowerCase() === "shield" || isShieldName(record.name) ? "shield" : "armor",
    subtype: record.category,
    rarity: "mundane",
    requires_attunement: false,
    attunement_requirements: null,
    weight: baseGearWeight(record.name, rulesetForDocument(record.document)),
    cost: baseGearCost(record.name),
    damage_rolls: null,
    armor: armorFromOpen5e(record, record.category.toLowerCase() === "shield" || isShieldName(record.name)),
    mechanics: {},
    properties: [],
    mastery: null,
    charges: null,
    recharge: null,
    spell_ids: [],
    weapon_range: null,
    versatile_damage: null,
    description: "",
  };
}

/** Open5e prices a magic item it has no price for at "0.00", and the rest as a bare number of gold pieces. */
function magicItemCost(cost: string | null): string | null {
  const gp = Number(cost);
  return cost === null || !(gp > 0) ? null : `${gp} gp`;
}

/**
 * `baseWeapons` is every weapon the same import fetched, keyed by Open5e key.
 * A magic weapon whose base is not in it throws rather than importing without
 * a range: that is the silent loss this lookup exists to end.
 */
export function mapOpen5eV2MagicItem(
  record: Open5eV2MagicItem,
  baseWeapons: ReadonlyMap<string, Open5eV2Weapon>,
  documentMetadata?: ReadonlyMap<string, Open5eDocumentRef>,
): ItemInsert {
  const baseWeapon = record.weapon ? baseWeapons.get(record.weapon.key) : undefined;
  if (record.weapon && !baseWeapon) {
    throw new Error(`Open5e magic weapon ${record.key} wraps ${record.weapon.key}, which the weapons fetch did not return`);
  }
  const itemType = record.weapon
    ? "weapon"
    : record.armor
      ? (isShieldName(record.armor.name) ? "shield" : "armor")
      : magicItemType(record.category.name, record.name);
  const armor = record.armor ? armorFromOpen5e(record.armor, itemType === "shield") : null;
  return {
    ...baseItem(record, documentMetadata),
    item_type: itemType,
    subtype: record.category.name,
    // Open5e says only "Wondrous Item"; where it is worn is read from its name once, here (#1305).
    worn_slot: deriveWornSlot({ name: record.name, item_type: itemType, subtype: record.category.name, tags: [] }),
    rarity: mapRarity(record.rarity.name),
    requires_attunement: record.requires_attunement,
    attunement_requirements: record.attunement_detail?.trim() || null,
    weight: record.weight ? Number(record.weight) : null,
    cost: magicItemCost(record.cost),
    damage_rolls: record.weapon?.damage_dice && record.weapon.damage_type
      ? [{ dice: record.weapon.damage_dice, type: record.weapon.damage_type.name.toLowerCase() }]
      : null,
    armor,
    // The bonus is on top of armour that has data: a "+1" item with no armour to add to gets no effect to hang it on.
    mechanics: armor !== null ? magicArmorMechanics(record.name) : record.weapon ? magicWeaponMechanics(record.name) : itemType === "ammunition" ? magicAmmunitionMechanics(record.name) : {},
    properties: record.weapon ? weaponProperties(record.weapon) : [],
    mastery: record.weapon ? weaponMastery(record.weapon) : null,
    charges: null,
    recharge: null,
    spell_ids: [],
    weapon_range: baseWeapon ? weaponRange(baseWeapon) : null,
    versatile_damage: record.weapon ? versatileDamage(record.weapon) : null,
    tags: itemType === "ammunition" ? ammunitionTags(record.name) : withLauncherAmmoTag([], record.weapon ? weaponProperties(record.weapon) : [], record.name),
    is_ration: isRationName(record.name),
    // A known upstream mistake in the text is corrected before it is stored (open5eErrata.ts, #1404).
    description: correctedItemText(record.key, record.desc),
  };
}

/**
 * All item categories use V2 native keys; no display-name deduplication.
 * Scoped to supported 5e documents — these endpoints ignore `document__key`
 * filtering entirely, so fetchAllFromDocuments's own assertion is load-bearing here.
 *
 * `documentKeys` defaults to every supported 5e document (the existing
 * in-app import's behavior, unchanged); pass it explicitly to scope the
 * fetch (e.g. the seed script's `--dry-run`/explicit doc-key CLI flags).
 */
export async function fetchOpen5eItems(documentKeys?: string[]): Promise<ItemInsert[]> {
  const keys = documentKeys ?? (await fetchSupported5eDocumentKeys());
  // The embedded `document` ref on a weapon/armor/magicitem record never
  // carries `licenses` (verified against the live API) — only the full
  // /v2/documents/ listing does. A document-metadata map keyed by document
  // key is fetched alongside the items themselves so the mapOpen5eV2*
  // functions can populate source_license.
  const [weapons, armor, magicItems, documents] = await Promise.all([
    fetchAllFromDocuments<Open5eV2Weapon>("https://api.open5e.com/v2/weapons/", keys),
    fetchAllFromDocuments<Open5eV2Armor>("https://api.open5e.com/v2/armor/", keys),
    fetchAllFromDocuments<Open5eV2MagicItem>("https://api.open5e.com/v2/magicitems/", keys),
    fetchOpen5eDocumentRefs(),
  ]);
  const documentMetadata = new Map(documents.map((document) => [document.key, document]));
  const baseWeapons = new Map(weapons.map((weapon) => [weapon.key, weapon]));
  return [
    ...weapons.map((record) => mapOpen5eV2Weapon(record, documentMetadata)),
    ...armor.map((record) => mapOpen5eV2Armor(record, documentMetadata)),
    ...magicItems.map((record) => mapOpen5eV2MagicItem(record, baseWeapons, documentMetadata)),
  ];
}
