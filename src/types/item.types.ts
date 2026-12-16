import type { Tables } from "./database.generated.ts";
import type { DamageRoll } from "../systems/dnd5e/dice/damageExpression.ts";
import type { VersionedContentMetadata } from "./content.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";
import type { RulesetKey } from "./ruleset.types.ts";
import type { InventorySlot } from "./inventory.types.ts";
import type { ItemArmor, ItemBases, ItemMechanics, ItemRecharge } from "./itemRules.types.ts";

export const ITEM_TYPES = [
  "weapon",
  "armor",
  "shield",
  "potion",
  "wondrous_item",
  "ring",
  "rod",
  "staff",
  "wand",
  "scroll",
  "ammunition",
  "gear",
  "tool",
  "vehicle",
  "trade_good",
  "crafting_material",
  "provision",
  "art_object",
  "service",
  "pack",
] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  weapon: "Weapon",
  armor: "Armor",
  shield: "Shield",
  potion: "Potion",
  wondrous_item: "Wondrous Item",
  ring: "Ring",
  rod: "Rod",
  staff: "Staff",
  wand: "Wand",
  scroll: "Scroll",
  ammunition: "Ammunition",
  gear: "Adventuring Gear",
  tool: "Tool",
  vehicle: "Vehicle",
  trade_good: "Trade Good",
  crafting_material: "Crafting Material",
  provision: "Provision",
  art_object: "Art Object",
  service: "Service",
  pack: "Pack / Bundle",
};

export const ITEM_RARITIES = [
  "mundane",
  "common",
  "uncommon",
  "rare",
  "very_rare",
  "legendary",
  "artifact",
] as const;
export type ItemRarity = (typeof ITEM_RARITIES)[number];

export const ITEM_RARITY_LABELS: Record<ItemRarity, string> = {
  mundane: "Mundane",
  common: "Common",
  uncommon: "Uncommon",
  rare: "Rare",
  very_rare: "Very Rare",
  legendary: "Legendary",
  artifact: "Artifact",
};

/** A rarity as words, for the plain string a chat drop carries; an unknown one is shown as written. */
export function itemRarityLabel(rarity: string): string {
  return (ITEM_RARITY_LABELS as Record<string, string | undefined>)[rarity] ?? rarity;
}

/** Frame colours for card printing, keyed by rarity */
export const RARITY_SURFACE_BG: Record<ItemRarity, string> = {
  mundane:      "bg-rarity-surface-mundane",
  common:       "bg-rarity-surface-common",
  uncommon:     "bg-rarity-surface-uncommon",
  rare:         "bg-rarity-surface-rare",
  very_rare:    "bg-rarity-surface-very-rare",
  legendary:    "bg-rarity-surface-legendary",
  artifact:     "bg-rarity-surface-artifact",
};

/** The same ramp as `var()` values, for borders, gradients and canvas — places
 *  a utility class cannot reach. Tint with `color-mix`, never by appending a
 *  hex alpha: that only ever worked on a hex literal. */
export const RARITY_SURFACE_VAR: Record<ItemRarity, string> = {
  mundane:      "var(--rarity-surface-mundane)",
  common:       "var(--rarity-surface-common)",
  uncommon:     "var(--rarity-surface-uncommon)",
  rare:         "var(--rarity-surface-rare)",
  very_rare:    "var(--rarity-surface-very-rare)",
  legendary:    "var(--rarity-surface-legendary)",
  artifact:     "var(--rarity-surface-artifact)",
};

/** Vivid badge colours for UI display */
export const RARITY_BG: Record<ItemRarity, string> = {
  mundane:      "bg-rarity-mundane",
  common:       "bg-rarity-common",
  uncommon:     "bg-rarity-uncommon",
  rare:         "bg-rarity-rare",
  very_rare:    "bg-rarity-very-rare",
  legendary:    "bg-rarity-legendary",
  artifact:     "bg-rarity-artifact",
};

/** The rarity as a bookmark tab's one-to-two letters (#1179): C U R VR L A, mundane "M". */
export const RARITY_LETTERS: Record<ItemRarity, string> = {
  mundane: "M",
  common: "C",
  uncommon: "U",
  rare: "R",
  very_rare: "VR",
  legendary: "L",
  artifact: "A",
};

/** Text-colour classes for the same ramp. */
export const RARITY_TEXT: Record<ItemRarity, string> = {
  mundane:      "text-rarity-mundane",
  common:       "text-rarity-common",
  uncommon:     "text-rarity-uncommon",
  rare:         "text-rarity-rare",
  very_rare:    "text-rarity-very-rare",
  legendary:    "text-rarity-legendary",
  artifact:     "text-rarity-artifact",
};

/** The same ramp as `var()` values, for borders, gradients and canvas — places
 *  a utility class cannot reach. Tint with `color-mix`, never by appending a
 *  hex alpha: that only ever worked on a hex literal. */
export const RARITY_VAR: Record<ItemRarity, string> = {
  mundane:      "var(--rarity-mundane)",
  common:       "var(--rarity-common)",
  uncommon:     "var(--rarity-uncommon)",
  rare:         "var(--rarity-rare)",
  very_rare:    "var(--rarity-very-rare)",
  legendary:    "var(--rarity-legendary)",
  artifact:     "var(--rarity-artifact)",
};

export const WEAPON_PROPERTIES = [
  "ammunition",
  "finesse",
  "heavy",
  "light",
  "loading",
  "reach",
  "special",
  "thrown",
  "two-handed",
  "versatile",
  "silvered",
  "adamantine",
] as const;
export type WeaponProperty = (typeof WEAPON_PROPERTIES)[number];

/**
 * 2024 PHB (SRD 5.2) weapon mastery properties. A weapon carries at most one of
 * these — distinct from `WEAPON_PROPERTIES`, which are toggled directly by DMs
 * in the item editor. Mastery is instead auto-extracted from Open5e's
 * `property.type === "Mastery"` entries (see `open5eImport.ts`) or set manually
 * for homebrew weapons, and only surfaces in 2024-ruleset campaigns.
 */
export const WEAPON_MASTERY_PROPERTIES = [
  "cleave",
  "graze",
  "nick",
  "push",
  "sap",
  "slow",
  "topple",
  "vex",
] as const;
export type WeaponMasteryProperty = (typeof WEAPON_MASTERY_PROPERTIES)[number];

/** One entry in a pack/bundle's contents list. */
export type BundleItemEntry = {
  library_item_id: string;
  quantity?: number;
};

/** One row of `browse_items` (#972): the slim card projection of a vault item,
 *  already merged (own rows shadow library twins) with its art defaults applied. */
export interface ItemBrowseRow {
  id: string;
  name: string;
  item_type: ItemType;
  rarity: ItemRarity;
  tags: string[];
  image_url: string | null;
  image_focal_point: Item["image_focal_point"];
  damage_rolls: DamageRoll[] | null;
  armor: ItemArmor | null;
  charges: number | null;
  /** An own row with a written document; library rows are always false. */
  has_content: boolean;
  /** Whether the item must be attuned to; low art's ledger and card show it (#1179). */
  requires_attunement: boolean;
  /** How many bases the entry comes on; 0 for an item that is its own thing. */
  base_count: number;
  campaign_id: string | null;
  /** A shared library row rather than one of the DM's own. */
  is_shared: boolean;
  /** A DM's typed source, or a library row's legacy slug ('srd' on bundled gear). */
  source: string | null;
  source_title: string | null;
  /** The book a library row (or a copy of one) belongs to: the key to label it by. */
  source_document_key: string | null;
}

/** One entry of the Source filter, as `browse_items` reports it. */
export interface ItemBrowseSource {
  /** `source_document_key`, else `source`: the same key an item's badge is labelled by. */
  slug: string;
  title: string | null;
}

/** What `browse_items` reports about the whole filtered result, whichever page
 *  a row is on. Only the first page (offset 0) carries it: the server does not
 *  recount the catalogue for every page scrolled. */
export interface ItemBrowseSummary {
  total: number;
  selectable_ids: string[];
  sources: ItemBrowseSource[];
}

/** One page of `browse_items`: its rows, plus the summary on the first page. */
export interface ItemBrowsePage extends Partial<ItemBrowseSummary> {
  rows: ItemBrowseRow[];
}

/** Columns this file narrows (a check-constrained text column into its union, a jsonb column into its shape). */
type ItemNarrowed =
  | "item_type"
  | "rarity"
  | "damage_rolls"
  | "armor"
  | "mechanics"
  | "recharge"
  | "bases"
  | "mastery"
  | "bundle_items"
  | "image_focal_point"
  | "mundane_image_focal_point"
  | "ai_provenance"
  | "ruleset"
  | "provenance";

/** Columns a hand-built `Item` (a static data file, a draft) may leave out; the database always returns them. */
type ItemLoose =
  | "worn_slot"
  | "is_ration"
  | "mastery"
  | "weapon_range"
  | "versatile_damage"
  | "source_title"
  | "source_url"
  | "bundle_items"
  | "image_focal_point"
  | "mundane_image_focal_point"
  | "ai_provenance"
  | "ruleset"
  | "conceptual_key"
  | "source_document_key"
  | "source_record_key"
  | "source_revision"
  | "source_license"
  | "provenance";

type ItemRow = Tables<"items">;

/**
 * What the columns mean beyond their type:
 * - `subtype`: e.g. "longsword", "chain mail", "saddle"
 * - `attunement_requirements`: e.g. "by a spellcaster"
 * - `armor`: the mundane armour or shield this item is, as data (#911 wave 5b); a magic bonus is an effect in `mechanics`.
 * - `mechanics`: what the item does while held, in the engine's vocabulary; `{}` for one that does nothing mechanical.
 * - `charges`: max charges (staff/wand/rod) or quantity (ammunition)
 * - `recharge`: when spent charges come back and how many (#1403); null: they do not. The spells an item casts are `mechanics.spells`.
 * - `weapon_range`: e.g. "80/320 ft." for ranged weapons.
 * - `versatile_damage`: e.g. "1d10" two-handed damage for versatile weapons.
 * - `source`: open5e document slug, used for filtering.
 * - `source_title`: human-readable document title, e.g. "Vault of Magic"
 * - `source_url`: link to the product page.
 * - `mundane_description`: shown to players before identification.
 * - `mundane_image_url`: artwork shown before identification.
 * - `campaign_id`: NULL = general (visible in all campaigns); set = only visible when that campaign is active.
 * - `dm_notes`: DM-only rich-text notes never shown to players.
 * - `content`: In-world written content (Tiptap JSON string) — what the object itself says. NULL = not a document
 *   item. Distinct from description (meta, about the item).
 * - `content_player_writable`: When true, campaign members may append item_entries to this item.
 */
export type Item = Omit<ItemRow, ItemNarrowed | ItemLoose> &
  Partial<Pick<ItemRow, Exclude<ItemLoose, ItemNarrowed>>> &
  VersionedContentMetadata & {
    item_type: ItemType;
    rarity: ItemRarity;
    /** For weapons. */
    damage_rolls: DamageRoll[] | null;
    armor: ItemArmor | null;
    mechanics: ItemMechanics;
    recharge: ItemRecharge | null;
    /** Set for an entry that comes on one of several bases; a held one is composed by `heldItem`. A hand-built item may leave it out. */
    bases?: ItemBases | null;
    /** 2024 PHB weapon mastery property (weapons only). */
    mastery?: WeaponMasteryProperty | null;
    bundle_items?: BundleItemEntry[] | null;
    image_focal_point?: { x: number; y: number } | null;
    mundane_image_focal_point?: { x: number; y: number } | null;
    ai_provenance?: AiProvenance | null;
  };

/**
 * The slim row a picker needs to list and filter items (#972): identity, the
 * type/rarity facets, art, and what `mergeLibraryWithCustom` needs to let an own
 * row shadow its library twin. Everything else is read by id once a row is
 * chosen. See `useItemIndex`.
 */
export interface ItemIndexEntry {
  id: string;
  name: string;
  item_type: ItemType;
  subtype: Item["subtype"];
  rarity: ItemRarity;
  cost: Item["cost"];
  /** Matched by the inventory add box's search, with name and subtype. */
  tags: string[];
  source: string | null;
  source_document_key: string | null;
  source_record_key: string | null;
  /** The concept every edition and book of this item shares; a shop kind's stock names its wares by it (#1449). Absent on an entry an older build persisted. */
  conceptual_key?: string | null;
  image_url: string | null;
  /** Where the paper doll wears it; null when it is not worn on one of the seven slots. */
  worn_slot?: InventorySlot | null;
  /** The bases the entry comes on, when it is chosen together with one (#1359). */
  bases?: ItemBases | null;
  /** What a search matches when it is more than the name: an entry is found by what it is called on each of its bases. Worked out by `useItemIndex`. */
  match_text?: string;
  /** True for a `library_items` row, false for one of the DM's own. */
  is_shared: boolean;
  /** Always null for a library row. */
  campaign_id: string | null;
  /** Author of an own row; null for a library row. With `campaign_id` null and
   *  another account's id, it is another DM's library (#590): readable, not editable. */
  user_id: string | null;
  ruleset: RulesetKey | null;
}

export type ItemInsert = Omit<
  Item,
  "id" | "user_id" | "created_at" | "updated_at" | "mundane_description" | "mundane_image_url" | "mundane_image_focal_point" | "campaign_id" | "dm_notes" | "content" | "content_player_writable"
> & {
  mundane_description?: string | null;
  mundane_image_url?: string | null;
  mundane_image_focal_point?: { x: number; y: number } | null;
  campaign_id?: string | null;
  dm_notes?: string | null;
  content?: string | null;
  content_player_writable?: boolean;
};
export type ItemUpdate = Partial<ItemInsert>;
/** Subset used by static data files — fields managed by the DB are omitted */
export type StaticItemData = Omit<ItemInsert, "user_id" | "curse_description" | "is_arcane_focus"> & { is_arcane_focus?: boolean };

/** A player- or DM-authored addition to a document item's writing. Append-only:
 *  authors own their own entries (RLS), nobody edits or deletes another's. `content` is a Tiptap JSON string, capped
 *  at 50000 chars by a check constraint; `party_member_id` is the in-fiction hand, null for the DM (or a departed member). */
export type ItemEntry = Tables<"item_entries">;

export type ItemEntryInsert = Omit<ItemEntry, "id" | "user_id" | "created_at" | "updated_at">;
export type ItemEntryUpdate = Pick<ItemEntry, "content">;

/** True for item types that can have weapon damage dice */
export function isWeaponType(t: ItemType): boolean {
  return t === "weapon" || t === "ammunition";
}

/** True for item types that can carry `armor` */
export function isArmorType(t: ItemType): boolean {
  return t === "armor" || t === "shield";
}

/** Item types that are inherently magical — showing the type before identification reveals the magic */
export const MAGIC_ONLY_ITEM_TYPES = new Set<ItemType>([
  "wondrous_item",
  "ring",
  "rod",
  "staff",
  "wand",
  "scroll",
]);
