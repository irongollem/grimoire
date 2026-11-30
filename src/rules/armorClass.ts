import type { PartyInventoryItem, InventorySlot } from "../types/inventory.types.ts";
import type { Item } from "../types/item.types.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import { inventoryItemRef } from "../lib/itemRef.ts";
import type { AcPart } from "../systems/dnd5e/engine/compose.ts";
import type { EffectSource, Sourced } from "../systems/dnd5e/engine/effects.types.ts";
import { resolveAc } from "../systems/dnd5e/engine/resolve.ts";
import type { ArmorWorn, EngineCondition, EngineFeature, EngineSubject, WornArmor, WornShield } from "../systems/dnd5e/engine/subject.types.ts";
import { abilityMod } from "./abilityScore.ts";
import { activeToggles } from "./features/characterFeatures.ts";

// Other folders still import `abilityMod` from here.
export { abilityMod };

/**
 * Armour Class is worked out from the character and their gear, never stored.
 *
 * What counts, in the book's terms:
 *  - Body armour on the paper doll's Body slot sets the base: light is
 *    base + Dex, medium is base + Dex (max +2), heavy is the base alone.
 *  - With no body armour the base is 10 + Dex, or the best calculation the
 *    character's features, conditions and items give (Unarmored Defense, Draconic
 *    Resilience, natural armour, Mage Armor, the Robe of the Archmagi): they are
 *    effects, and the engine (`systems/dnd5e/engine`) puts the number together. A
 *    character uses one calculation, so the highest they qualify for wins.
 *  - A shield counts only in the Off hand slot.
 *  - Magic items that give a flat bonus count while worn (and attuned if they
 *    ask for it): see `BONUS_ITEMS`.
 *  - Wild Shape is not handled here: the beast's AC replaces all of this, and
 *    callers apply `wildshape_state.beast_ac` before asking.
 */

// ── Armour parsing ───────────────────────────────────────────────────────────

/**
 * How a piece of body armour applies the wearer's Dexterity modifier to AC.
 * - "none"   heavy armour: fixed base, Dex ignored.
 * - "full"   light armour: base + full Dex modifier.
 * - "capped" medium armour: base + Dex modifier, but no more than `maxDex`.
 */
export type ArmorDexMode = "none" | "full" | "capped";

export interface ParsedArmor {
  /** Base AC before any Dex contribution. */
  base: number;
  dex: ArmorDexMode;
  /** Upper bound on the Dex bonus when `dex === "capped"` (medium armour = 2). */
  maxDex: number | null;
}

/**
 * Parse an `armor_class` string into structured AC components.
 *   "18"                        heavy, base 18
 *   "11 + Dex modifier"         light, base 11
 *   "14 + Dex modifier (max 2)" medium, base 14, Dex capped at 2
 *   "+1 (12 + Dex modifier)"    magic text with the bonus written first: base 13
 *
 * Returns null when the string has no readable base, so callers can say so
 * instead of guessing one.
 */
export function parseArmorClass(armorClass: string | null | undefined): ParsedArmor | null {
  if (!armorClass) return null;
  let text = armorClass;
  let bonus = 0;
  const magic = text.match(/^\s*\+(\d+)\s*\((.*)\)\s*$/);
  if (magic) {
    bonus = parseInt(magic[1], 10);
    text = magic[2];
  }
  const baseMatch = text.match(/^\s*(\d+)/);
  if (!baseMatch) return null;
  const base = parseInt(baseMatch[1], 10) + bonus;
  if (!/dex/i.test(text)) return { base, dex: "none", maxDex: null };
  const capMatch = text.match(/max\s*(\d+)/i);
  if (capMatch) return { base, dex: "capped", maxDex: parseInt(capMatch[1], 10) };
  return { base, dex: "full", maxDex: null };
}

/** Standard shield bonus, used when a shield item has no parseable armor_class. */
const DEFAULT_SHIELD_BONUS = 2;

/** The AC a shield gives: "2", "+2", "3 (magic)" read as the first signed integer. */
export function parseShieldAcBonus(armorClass: string | null | undefined): number {
  if (!armorClass) return DEFAULT_SHIELD_BONUS;
  const match = armorClass.match(/[+-]?\s*\d+/);
  if (!match) return DEFAULT_SHIELD_BONUS;
  return parseInt(match[0].replace(/\s+/g, ""), 10);
}


/** The Dex modifier this armour lets through. A cap limits the bonus, never a penalty. */
function dexApplied(armor: ParsedArmor, dex: number): number {
  if (armor.dex === "none") return 0;
  const mod = abilityMod(dex);
  return armor.dex === "capped" ? Math.min(mod, armor.maxDex ?? 0) : mod;
}

/** Resolve parsed armour to a concrete AC for a given Dexterity score. */
export function armorAcFor(parsed: ParsedArmor, dex: number): number {
  return parsed.base + dexApplied(parsed, dex);
}

// ── Gear data ────────────────────────────────────────────────────────────────

/**
 * Armour the library lists without an `armor_class`, keyed by conceptual key.
 * Read from the 2014 and 2024 `library_items` rows: Elven Chain and its 2024
 * forms, Glamoured Studded Leather, Dwarven Plate and Dragon Scale Mail all
 * state their AC only in prose.
 */
const NAMED_ARMOR: Record<string, ParsedArmor> = {
  elven_chain: { base: 14, dex: "capped", maxDex: 2 },
  elven_chain_shirt: { base: 14, dex: "capped", maxDex: 2 },
  elven_chain_mail: { base: 17, dex: "none", maxDex: null },
  glamoured_studded_leather: { base: 13, dex: "full", maxDex: null },
  dwarven_plate: { base: 20, dex: "none", maxDex: null },
  dwarven_half_plate: { base: 17, dex: "capped", maxDex: 2 },
  dragon_scale_mail: { base: 15, dex: "capped", maxDex: 2 },
};

/** Ordinary armours by name, for the "Mithral Armor (Plate)" family that wears like its base. */
const BASE_ARMOR: Record<string, ParsedArmor> = {
  padded: { base: 11, dex: "full", maxDex: null },
  leather: { base: 11, dex: "full", maxDex: null },
  studded_leather: { base: 12, dex: "full", maxDex: null },
  hide: { base: 12, dex: "capped", maxDex: 2 },
  chain_shirt: { base: 13, dex: "capped", maxDex: 2 },
  scale_mail: { base: 14, dex: "capped", maxDex: 2 },
  breastplate: { base: 14, dex: "capped", maxDex: 2 },
  half_plate: { base: 15, dex: "capped", maxDex: 2 },
  ring_mail: { base: 14, dex: "none", maxDex: null },
  chain_mail: { base: 16, dex: "none", maxDex: null },
  splint: { base: 17, dex: "none", maxDex: null },
  plate: { base: 18, dex: "none", maxDex: null },
};

/** Item families whose AC is the named base armour with no change (Mithral, Armor of Resistance, ...). */
const BASE_ARMOR_FAMILY = /^(?:mithral_armor|armor_of_resistance|armor_of_vulnerability)_(.+?)(?:_armor)?$/;

/** A flat AC bonus a magic item gives while it is worn. */
interface BonusItem {
  bonus: number;
  /** Slots it must sit in. Absent: any carried copy that is attuned counts (an Ioun stone orbits you). */
  slots?: readonly InventorySlot[];
  attuned: boolean;
  /** Only while wearing no armour and using no shield (Bracers of Defense). */
  unprotectedOnly?: boolean;
  /** The same bonus also applies to saving throws (DMG 2014 ch. 7: Ring and Cloak of Protection, Staff of Power). */
  saves?: true;
}

/** Flat AC bonuses, keyed by library `conceptual_key`. Read from the item text, not parsed at runtime. */
export const BONUS_ITEMS: Record<string, BonusItem> = {
  ring_of_protection: { bonus: 1, slots: ["ring"], attuned: true, saves: true },
  cloak_of_protection: { bonus: 1, slots: ["shoulders"], attuned: true, saves: true },
  bracers_of_defense: { bonus: 2, slots: ["hands"], attuned: true, unprotectedOnly: true },
  ioun_stone_protection: { bonus: 1, attuned: true },
  staff_of_power: { bonus: 2, slots: ["main_hand", "off_hand"], attuned: true, saves: true },
};

/** Robe of the Archmagi: an unarmoured calculation carried on an item (15 + Dex, no armour). */
const ROBE_KEY = "robe_of_the_archmagi";

function slugKey(name: string): string {
  return name.toLowerCase().replace(/\+\d+/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function itemKey(item: Item): string {
  return item.conceptual_key ?? slugKey(item.name);
}

/** The armour an item wears as, or null when its AC cannot be read. */
export function armorOfItem(item: Item): ParsedArmor | null {
  const parsed = parseArmorClass(item.armor_class);
  if (parsed) return parsed;
  const key = itemKey(item);
  const named = NAMED_ARMOR[key];
  if (named) return named;
  const family = key.match(BASE_ARMOR_FAMILY);
  return family ? (BASE_ARMOR[family[1]] ?? null) : null;
}

// ── Gear ─────────────────────────────────────────────────────────────────────

/** One thing a character has on, with the item it resolves to. */
export interface WornGear {
  slot: InventorySlot | null;
  attuned: boolean;
  item: Item;
}

/**
 * Equipped, non-ruined gear per carrier. Attunement-only gear (an Ioun stone)
 * also counts from the pack, because the stone orbits you rather than being worn.
 */
export function wornGearByMember(
  inventory: PartyInventoryItem[],
  items: Item[],
): Record<string, WornGear[]> {
  const itemById = new Map(items.map((i) => [i.id, i]));
  const result: Record<string, WornGear[]> = {};
  for (const inv of inventory) {
    // `inventoryItemRef`, not `item_id`: gear picked from the shared library is
    // referenced by `library_item_id` and never counted otherwise (#956).
    const ref = inventoryItemRef(inv);
    if (!inv.carried_by || !ref || inv.quality === "ruined") continue;
    const item = itemById.get(ref);
    if (!item) continue;
    const equipped = inv.location === "equipped";
    const orbiting = inv.is_attuned && BONUS_ITEMS[itemKey(item)]?.slots === undefined;
    if (!equipped && !orbiting) continue;
    (result[inv.carried_by] ??= []).push({ slot: equipped ? inv.slot : null, attuned: inv.is_attuned, item });
  }
  return result;
}

// ── The calculation ──────────────────────────────────────────────────────────

/** What the calculation reads from a character. A `PartyMember` satisfies this. */
export interface AcMember {
  id: string;
  ruleset?: RulesetKey | null;
  level: number;
  proficiency_bonus: number;
  str: number;
  dex: number;
  con: number;
  int: number;
  wis: number;
  cha: number;
  /** The toggles a feature switches on (`rage_active`) are read from here. */
  class_choices: Record<string, unknown>;
}

export type { AcPart };

export interface AcBreakdown {
  total: number;
  /** The lines of the calculation, in order. They sum to the total. */
  parts: AcPart[];
  /** Plain-language reasons the number is not higher, for a player who has not set up their gear. */
  notes: string[];
}

/** The kind of body armour a parsed one is: heavy ignores Dex, light takes all of it, medium takes a capped part. */
function armorKind(armor: WornArmor): ArmorWorn {
  return armor.dexCap === "none" ? "heavy" : armor.dexCap === null ? "light" : "medium";
}

function dexCapOf(armor: ParsedArmor): WornArmor["dexCap"] {
  return armor.dex === "none" ? "none" : armor.dex === "full" ? null : (armor.maxDex ?? 0);
}

/**
 * The body armour an item wears as, in the engine's structured form, or null when its AC cannot be read. The one place an item
 * becomes worn armour (#1305: wave 5b replaces its source, the `armor_class` text and the named tables, with item data).
 */
export function wornArmorOf(item: Item): WornArmor | null {
  const armor = armorOfItem(item);
  return armor ? { label: item.name, base: armor.base, dexCap: dexCapOf(armor) } : null;
}

/** The shield an item is, in the engine's structured form. The one place an item becomes a shield (see `wornArmorOf`). */
export function wornShieldOf(item: Item): WornShield {
  return { label: item.name, bonus: parseShieldAcBonus(item.armor_class) };
}

/**
 * What worn items do to AC, as effects (#911 wave 5a; wave 5b makes them data on the items): a flat bonus while worn and
 * attuned as the table asks (`BONUS_ITEMS`), and the Robe of the Archmagi's calculation. One place builds them, so the
 * engine counts them like any other source. The notes are the reasons an item gives nothing yet.
 */
function gearEffects(gear: readonly WornGear[]): { effects: Sourced[]; notes: string[] } {
  const effects: Sourced[] = [];
  const notes: string[] = [];
  gear.forEach((g, index) => {
    // One source per row of gear, so two worn Rings of Protection are two bonuses, not one counted twice.
    const source: EffectSource = { kind: "item", id: `${g.item.id}#${index}`, label: g.item.name };
    const rule = BONUS_ITEMS[itemKey(g.item)];
    if (rule) {
      if (rule.attuned && !g.attuned) {
        notes.push(`Attune to ${g.item.name} to use its +${rule.bonus} AC.`);
      } else if (!rule.slots || (g.slot && rule.slots.includes(g.slot))) {
        effects.push({
          effect: { kind: "ac_bonus", add: [{ kind: "flat", value: rule.bonus }], ...(rule.unprotectedOnly ? { when: { armor: "none", shield: false } } : {}) },
          source,
        });
      }
    }
    if (g.slot === "clothes" && g.attuned && itemKey(g.item) === ROBE_KEY) {
      effects.push({
        effect: { kind: "ac_base", label: g.item.name, base: 15, add: [{ kind: "ability", ability: "dex" }], allows_shield: true, when: { armor: "none" } },
        source,
      });
    }
  });
  return { effects, notes };
}

/**
 * A character's AC and how it is made: the engine's composition over the character's scores, the armour and shield worn, the
 * effects of its features and conditions, and the items it wears. Pure: hand it the member, the gear `wornGearByMember`
 * found for them, the features `grantedFeatures` returned (as `engineFeaturesOf` reads them) and their conditions.
 * Wild Shape is not handled here: the beast's AC replaces all of this, and callers apply `wildshape_state.beast_ac` first.
 */
export function calculateAc(
  member: AcMember,
  gear: readonly WornGear[],
  features: readonly EngineFeature[],
  conditions: readonly EngineCondition[],
): AcBreakdown {
  const notes: string[] = [];

  const bodyItem = gear.find((g) => g.slot === "body" && g.item.item_type === "armor" && wornArmorOf(g.item));
  const armor = bodyItem ? wornArmorOf(bodyItem.item) : null;
  if (!bodyItem && gear.some((g) => g.slot === "body" && g.item.item_type === "armor")) {
    notes.push("Your body armor has no armor class listed, so it adds nothing yet.");
  }
  const shieldGear = gear.find((g) => g.slot === "off_hand" && g.item.item_type === "shield");
  const strayShield = gear.find((g) => g.item.item_type === "shield" && g.slot !== "off_hand" && g.slot !== null);

  const items = gearEffects(gear);
  notes.push(...items.notes);
  const subject: EngineSubject = {
    level: member.level,
    proficiencyBonus: member.proficiency_bonus,
    abilityScores: { str: member.str, dex: member.dex, con: member.con, int: member.int, wis: member.wis, cha: member.cha },
    conditions,
    features,
    extra: items.effects,
    armor: armor ? armorKind(armor) : "none",
    wornArmor: armor,
    shield: shieldGear ? wornShieldOf(shieldGear.item) : null,
    toggles: [...activeToggles(member.class_choices)],
    speeds: {},
    senses: {},
    size: "medium",
  };
  const resolved = resolveAc(subject, { ruleset: member.ruleset === "2024" ? "2024" : "2014" });

  if (resolved.restricted.armor && armor) notes.push(`Your ${resolved.restricted.armor.source.label}: armour does not count.`);
  if (resolved.restricted.shield && shieldGear) notes.push(`Your ${resolved.restricted.shield.source.label}: a shield does not count.`);
  if (resolved.shieldIgnoredBy) notes.push(`${resolved.shieldIgnoredBy.source.label} does not work while you use a shield.`);
  // Only worth saying when the plain 10 + Dex base is all the character has: an Unarmored Defense, Mage Armor or natural
  // armour is unarmoured on purpose, and putting armour on would lower their AC or switch the feature off.
  if (!armor && resolved.baseEffects === 0) notes.push("Nothing is equipped in your Body slot.");
  if (!shieldGear && strayShield) notes.push("Your shield only counts in the Off hand slot.");

  return { total: resolved.value, parts: resolved.parts, notes };
}

/**
 * What a character's gear adds to every saving throw: the bonus of each worn, attuned item whose rule says it reaches
 * saves (DMG 2014 ch. 7: "+1 bonus to AC and saving throws" on a Ring or Cloak of Protection, +2 on a Staff of Power),
 * read from the same `BONUS_ITEMS` table and by the same attunement and slot rules as the AC bonus. Bracers of Defense and
 * an Ioun stone of protection give AC only, so they are not here.
 */
export function savingThrowItemBonus(gear: readonly WornGear[]): number {
  let sum = 0;
  for (const g of gear) {
    const rule = BONUS_ITEMS[itemKey(g.item)];
    if (!rule?.saves) continue;
    if (rule.attuned && !g.attuned) continue;
    if (rule.slots && !(g.slot && rule.slots.includes(g.slot))) continue;
    sum += rule.bonus;
  }
  return sum;
}

/** The breakdown as one line for a tooltip: "Chain Mail 16, Dexterity +0, Shield +2". */
export function describeAc(breakdown: AcBreakdown): string {
  return breakdown.parts
    .map((p, i) => (i === 0 ? `${p.label} ${p.value}` : `${p.label} ${p.value >= 0 ? "+" : "−"}${Math.abs(p.value)}`))
    .join(", ");
}
