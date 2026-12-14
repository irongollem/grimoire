// Registry of DM-facing entity types exposed to the MCP server.
//
// One entry per type drives `search` / `get` / `list` / `create` / `update`
// generically, so adding a new entity is a single registry line rather than new
// tool code. Tenancy is NOT enforced here — every query runs through a Supabase
// client carrying the DM's OAuth JWT, so the existing RLS policies
// (`user_id = auth.uid()` plus campaign visibility) scope results automatically.
//
// Notes baked in from the schema:
//   • `quests`, `notes`, `rules` name their entity in `title`, not `name`.
//   • Heavy JSONB columns (`stat_block`, `combatants`, `content`, trap `description`,
//     …) are kept OUT of `searchFields`/list columns — `get` returns them via `*`.
//   • Image columns are never writable. Art lands in a storage bucket under a
//     path convention (`srd/` for canonical, `{userId}/` for private) via a
//     signed upload, and a bare URL write would let a caller point an entity at
//     any object it likes. `get_image` reads art; writing it stays in the UI.

import { structureStatBlock, type ProseStatBlockFields } from "../../../../src/rules/statBlock/structureStatBlock.ts";
import { classLabel, type ClassLabelRow } from "../../../../src/lib/party/classLabel.ts";
import { monsterStatBlockProblem } from "./statBlockShape.ts";
import {
  ITEM_ARMOR_DESCRIPTION,
  ITEM_BASES_DESCRIPTION,
  ITEM_BASES_SHAPE,
  ITEM_ARMOR_SHAPE,
  ITEM_MECHANICS_DESCRIPTION,
  ITEM_MECHANICS_SHAPE,
  ITEM_RECHARGE_DESCRIPTION,
  ITEM_RECHARGE_SHAPE,
  itemArmorProblem,
  itemBasesProblem,
  itemMechanicsProblem,
  itemRechargeShapeProblem,
} from "./itemRulesShape.ts";
import { deriveWornSlot, WORN_SLOTS } from "../../../../src/lib/inventory/wornSlot.ts";
import { resolveMonsterSpellcasting } from "./monsterSpellcasting.ts";
import type { ToolContext } from "./tools.ts";
import { NPC_MEMORY_KINDS, SECRET_ENTITY_TYPES } from "../npcMemories.ts";

/**
 * Writable-field value kinds the `create`/`update` tools validate + coerce.
 *
 * Note there is no rich-text kind. Several writable columns are Tiptap-backed
 * (npc `backstory`, item `description`, trap `description`, rule `content`, …)
 * and take plain text here: every reader — `RichTextEditor.parseContent`,
 * `renderTiptapHtml`, `tiptapToPlainText` — falls back to treating a
 * non-document value as a paragraph of legacy plain text, which is precisely
 * the shape the DB held before those fields were migrated. That holds for the
 * JSONB ones too: PostgREST stores a JS string in a `jsonb` column as a JSON
 * string scalar, and it reads back as the same string.
 */
export type FieldType =
  | "text"
  | "enum"
  | "number"
  | "boolean"
  | "uuid"
  | "text[]"
  | "uuid[]"
  | "json";

export interface FieldDef {
  type: FieldType;
  /** Required on create (ignored on update — updates are partial). */
  required?: boolean;
  /** Allowed values when `type` is "enum". */
  values?: readonly string[];
  /** Inclusive bounds for `number`, mirroring the column's CHECK constraint. */
  min?: number;
  max?: number;
  /**
   * Compact shape hint for `json`, surfaced in the tool description — the one
   * kind whose payload an agent cannot guess from the field name.
   */
  shape?: string;
  /**
   * Deeper check for `json`, run after the object/array test: returns the first
   * problem as a sentence the agent can act on, or null. For payloads whose
   * readers depend on leaf types the generic check cannot see.
   */
  check?: (value: object) => string | null;
  /**
   * Rewrites a `json` value after `check` passes and before it is written. For a
   * payload that is stored in a derived form the client need not (or cannot) send:
   * the monster stat block arrives as prose and is stored structured (#1017).
   */
  transform?: (value: object) => object;
  /** Short hint surfaced in the tool description. */
  description?: string;
}

/** The word that clears an item's worn slot: a null field means "leave unchanged" over MCP, so "none" says "worn nowhere". */
const NO_WORN_SLOT = "none";

/**
 * An item's worn slot over MCP (#1305): "none" is stored as null; on create, a caller that names no slot gets the one its
 * words place it on (`deriveWornSlot`, read once here and stored), as every other creation path does.
 */
export function resolveItemWornSlot(
  _ctx: ToolContext,
  fields: Record<string, unknown>,
  existing: { id: string } | null,
): Promise<Record<string, unknown>> {
  if (fields.worn_slot === NO_WORN_SLOT) return Promise.resolve({ ...fields, worn_slot: null });
  if (existing !== null || fields.worn_slot !== undefined) return Promise.resolve(fields);
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((t): t is string => typeof t === "string") : []);
  return Promise.resolve({
    ...fields,
    worn_slot: deriveWornSlot({
      name: typeof fields.name === "string" ? fields.name : "",
      item_type: typeof fields.item_type === "string" ? fields.item_type : "gear",
      subtype: typeof fields.subtype === "string" ? fields.subtype : null,
      tags: strings(fields.tags),
    }),
  });
}

/**
 * Declares the columns the `create`/`update` tools may write for an entity.
 * Entities without a `create` block are read-only over MCP. `user_id`, `id`,
 * and the timestamps are NEVER fields — `user_id` is forced to the caller and
 * the rest are DB-managed.
 */
export interface CreateDef {
  fields: Record<string, FieldDef>;
}

export interface EntityDef {
  /** Canonical type key exposed to the AI (also the value in tool enums). */
  type: string;
  /** Human label for descriptions. */
  label: string;
  /** Postgres table name. */
  table: string;
  /** Human-name column: "name" | "title". */
  nameField: string;
  /** Short text column used for list snippets (must be TEXT, never JSONB). */
  summaryField?: string;
  /** TEXT columns matched by `search` via ilike (never JSONB columns). */
  searchFields: string[];
  /** Extra lightweight columns to include in list/search rows. */
  extraListColumns?: string[];
  /**
   * Related rows read along with every row of this type (PostgREST embed syntax, e.g.
   * `classes:character_classes!fk(class_name,levels)`), for what the table does not hold itself. They ride in `list`,
   * `search`, `get`, `create` and `update` results under the embed's alias. A character's classes are such rows.
   */
  readEmbed?: string;
  /**
   * Fields the database works out and `select("*")` does not return (PostgREST computed fields, e.g. a character's `level`),
   * read with every row of this type in `get`, `create` and `update`. `extraListColumns` carries them in `list` and `search`.
   */
  computedColumns?: string[];
  /** A list/search snippet worked out from the row (with its embed) when no one column says it; wins over `summaryField`. */
  summaryFrom?: (row: Record<string, unknown>) => string | null;
  /**
   * Text that lives on rows of another table which point at this one, and that `search` must still find this row by
   * (a character is found by its class, which is a `character_classes` row). `search` asks the child table which
   * parents match and ORs their ids into the row's own text match.
   */
  searchChildren?: { table: string; parentColumn: string; fields: string[] };
  /**
   * How the table's `campaign_id` behaves, which decides how a `campaign_id`
   * argument filters `list`/`search`:
   *
   *   "owned"  — the column names the campaign the row belongs to; filter with
   *              an equality match (npcs, quests, party members, …).
   *   "shared" — the column is an optional narrowing of a global library, where
   *              NULL means "available in every campaign" (items, monsters,
   *              spells, traps, rules). Filtering must therefore keep the NULL
   *              rows, or a campaign-scoped search hides the DM's whole
   *              general catalogue.
   *
   * All five "shared" tables were declared unscoped here until write support
   * landed: they predate their own `campaign_id` columns (added between May and
   * Aug 2026), so a `campaign_id` argument was silently ignored for them and
   * "list the items in this campaign" quietly answered with every campaign's.
   * See #596 for the separate question of what the *default* scope should be.
   */
  campaignScope: "owned" | "shared";
  /** Writable fields for `create`/`update`. Omit to keep the entity read-only. */
  create?: CreateDef;
  /**
   * Async work on validated fields before a write: what a field's sync `transform` cannot do because it needs the
   * database (a monster's spell names becoming spell ids). Runs on create and update; `existing` is the row being
   * updated, null on create. Returns the fields to write.
   */
  prepareWrite?: (
    ctx: ToolContext,
    fields: Record<string, unknown>,
    existing: { id: string } | null,
  ) => Promise<Record<string, unknown>>;
  /**
   * The semantic-search corpus this entity feeds, or omitted when it has none
   * (spells, quests, traps, … are not embedded). `create`/`update` queue the
   * written row for embedding through it, exactly as the app's own mutations
   * do via `queueItemEmbedding` and its siblings.
   *
   * Without this an entity written over MCP is real in the vault but invisible
   * to every retrieval-backed generator until an admin happens to run the
   * backfill — which is the whole shape of #838: the embed-on-write hook lives
   * in the Vue mutations, so every write path that does not go through them
   * silently skips it.
   *
   * Monsters have their own edge function (#595) whose single mode takes
   * `monster_id`; everything else shares embed-content's `entity` + `id`
   * (#600/#602). That is why this carries the function name rather than a bare
   * flag.
   */
  embedOnWrite?: EmbedOnWriteTarget;
  /**
   * A type-specific step around the generic insert, named here and implemented
   * in tools.ts (`CREATE_STEPS`) because it needs a Supabase client and this
   * file is pure data. The registry says WHICH step a type takes; the tool
   * layer owns HOW, so no type is special-cased by name in the generic path.
   */
  createStep?: CreateStepName;
  /**
   * Fields a caller may not write, with the sentence to return when they try.
   * Checked before the generic whitelist so the caller gets the reason instead
   * of "Unknown field". `create` and `update` are separate because a field can
   * be a legitimate input on one and not the other (party_member `class`).
   */
  refusedFields?: { create?: Record<string, string>; update?: Record<string, string> };
  /**
   * Image columns exposable as MCP image blocks via `get_image`, keyed by a
   * short `which` selector (e.g. "portrait", "map"). Insertion order matters:
   * the first entry is the default when the caller omits `which`. Omit for
   * entities that carry no art.
   */
  imageFields?: Record<string, string>;
}

/** The named type-specific create steps tools.ts implements. */
export type CreateStepName = "npc_memory_session" | "note_recap";

/** Which embedding edge function owns an entity's corpus — see `EntityDef.embedOnWrite`. */
export type EmbedOnWriteTarget =
  | { fn: "embed-monsters" }
  | { fn: "embed-content"; entity: "npc" | "faction" | "location" | "note" | "item" };

// Enum value-lists. `QUEST_STATUS` and `LOCATION_TYPE` mirror real DB enums
// (quest_status_enum, location_type_enum); the rest mirror the `as const`
// vocabularies in src/types/*.types.ts, which are the app's source of truth for
// columns the DB stores as bare TEXT.
//
// They are copied rather than imported because the dependency only runs one way
// — the app resolves `@edge-shared/*`, but a Deno-hosted function cannot resolve
// `@/*` (see _shared/cdn-buckets.ts for the same constraint). Divergence is not
// left to a "keep in sync" comment: registry.test.ts imports both sides and
// fails on any mismatch.
const QUEST_STATUS = [
  "active",
  "on_hold",
  "completed",
  "failed",
  "undiscovered",
] as const;
const LOCATION_TYPE = [
  "continent",
  "region",
  "country",
  "city",
  "town",
  "village",
  "district",
  "building",
  "room",
  "dungeon",
  "wilderness",
  "other",
  "world",
  "plane",
  "store",
  "tavern",
  "inn",
] as const;

// src/types/item.types.ts
const ITEM_TYPE = [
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
const ITEM_RARITY = [
  "mundane",
  "common",
  "uncommon",
  "rare",
  "very_rare",
  "legendary",
  "artifact",
] as const;
const WEAPON_MASTERY = [
  "cleave",
  "graze",
  "nick",
  "push",
  "sap",
  "slow",
  "topple",
  "vex",
] as const;

// src/types/monster.types.ts
const MONSTER_TYPE = [
  "aberration",
  "beast",
  "celestial",
  "construct",
  "dragon",
  "elemental",
  "fey",
  "fiend",
  "giant",
  "humanoid",
  "monstrosity",
  "ooze",
  "plant",
  "undead",
] as const;
const MONSTER_SIZE = [
  "tiny",
  "small",
  "medium",
  "large",
  "huge",
  "gargantuan",
] as const;

// src/types/spell.types.ts
const SPELL_SCHOOL = [
  "abjuration",
  "conjuration",
  "divination",
  "enchantment",
  "evocation",
  "illusion",
  "necromancy",
  "transmutation",
] as const;
const SPELL_ATTACK_TYPE = [
  "ranged_spell",
  "melee_spell",
  "save",
  "automatic",
  "none",
] as const;
const SAVE_ATTRIBUTE = ["STR", "DEX", "CON", "INT", "WIS", "CHA"] as const;
const SAVE_EFFECT = ["half", "negates", "special"] as const;
const AOE_SHAPE = [
  "sphere",
  "cone",
  "line",
  "cylinder",
  "cube",
  "emanation",
] as const;

// src/types/canon.types.ts
// A backstory is opened by `open_backstory` (it needs a character), so a create never offers it.
const CANON_CREATE_PART = ["premise", "truth", "force", "secret", "question", "lore"] as const;
const PREMISE_KIND = ["pitch", "theme", "table", "voice", "look", "line", "veil"] as const;
const KNOWLEDGE_MARK = ["all", "some", "secret"] as const;
// The audience value (#1292, `public.audience`); the pair with `audience_members` is checked in `validateFields`.
const AUDIENCE_VALUES = ["nobody", "party", "members"] as const;

// src/types/trap.types.ts
const TRAP_TYPE = ["Mechanical", "Magical", "Hybrid", "Environmental"] as const;
const TRAP_TRIGGER = [
  "Tripwire",
  "Pressure Plate",
  "Proximity",
  "Visual",
  "Sound",
  "Magic Sensor",
  "Manual",
  "Other",
] as const;
const TRAP_RESET_TYPE = ["None", "Automatic", "Manual"] as const;

// src/types/rule.types.ts
const RULE_CATEGORY = [
  "Combat",
  "Exploration",
  "Social",
  "Crafting",
  "Magic",
  "Environment",
  "Economy",
  "Other",
] as const;

/**
 * `[{dice, type}]` damage lists — the same shape on item `damage_rolls`, trap
 * `damage_entries` and spell `damage_rolls`. Declared once so the three tool
 * descriptions cannot drift apart.
 */
const DAMAGE_LIST: FieldDef = {
  type: "json",
  shape: '[{dice,type}]',
  description: 'e.g. [{"dice":"1d8","type":"slashing"}]; "type" may be "" for untyped.',
};

/**
 * A campaign_id on one of the "shared" library tables. NULL files the row in the
 * DM's general catalogue, visible from every campaign — which is what an
 * agentic ingest of a rulebook or a source image usually wants.
 */
const SHARED_CAMPAIGN_ID: FieldDef = {
  type: "uuid",
  description: "Omit for the general catalogue (visible in every campaign); set to confine it to one.",
};

/** Why `class`/`subclass` cannot be written to an existing character. */
const CLASS_CHANGE_REFUSAL =
  "A character's class is changed by levelling up or down in the app, not by editing a field.";

/** Why a new character takes no class, subclass or level: it is made at level 1 with no class, as in the app. */
const CLASS_CREATE_REFUSAL =
  "A new character is made classless at level 1, and its player picks the class (and a subclass) in the app, where the level-up records everything the class gives. It cannot be set over MCP.";

const LEVEL_CHANGE_REFUSAL =
  "A character's level is the levels it has given to its classes plus the ones it holds unspent. It changes by levelling up or down in the app, not by editing a field.";

/** Why `campaign_id` is not a memory field. */
const MEMORY_CAMPAIGN_REFUSAL = "A memory belongs to its NPC's campaign; it is set from npc_id.";

const SECRET_REF_DESCRIPTION =
  "The [secret] block this line discloses: the entity's type and id, and the block's secretId from the entity's text (attrs.secretId of a secretBlock node). All three or none.";

export const ENTITY_REGISTRY: Record<string, EntityDef> = {
  npc: {
    type: "npc",
    label: "NPC",
    table: "npcs",
    nameField: "name",
    summaryField: "occupation",
    searchFields: [
      "name",
      "occupation",
      "personality",
      "backstory",
      "appearance",
      "notes",
      "alignment",
      "status",
    ],
    extraListColumns: ["alignment", "status"],
    campaignScope: "owned",
    embedOnWrite: { fn: "embed-content", entity: "npc" },
    imageFields: {
      portrait: "portrait_url",
      disguise: "disguise_portrait_url",
    },
    create: {
      fields: {
        name: { type: "text", required: true },
        campaign_id: {
          type: "uuid",
          description: "Campaign to file this NPC under.",
        },
        location_id: { type: "uuid" },
        race: { type: "text" },
        alignment: { type: "text" },
        age: { type: "text" },
        occupation: { type: "text" },
        appearance: { type: "text" },
        personality: { type: "text" },
        voice: {
          type: "text",
          description:
            "How they talk, plain text, 400 characters: pace, turns of phrase, a line they might say. DM-only.",
        },
        backstory: { type: "text" },
        notes: { type: "text" },
        status: {
          type: "text",
          description:
            "Free text, e.g. alive / dead / missing. Defaults to alive.",
        },
        relationship: {
          type: "text",
          description:
            "e.g. friendly / hostile / neutral. Defaults to neutral.",
        },
        relevance: {
          type: "number",
          description: "1 (minor) to 5 (major). Defaults to 3.",
        },
        tags: { type: "text[]" },
      },
    },
  },
  monster: {
    type: "monster",
    label: "Monster",
    table: "monsters",
    nameField: "name",
    summaryField: "monster_type",
    searchFields: [
      "name",
      "description",
      "notes",
      "monster_type",
      "size",
      "alignment",
    ],
    extraListColumns: ["size", "alignment"],
    campaignScope: "shared",
    embedOnWrite: { fn: "embed-monsters" },
    prepareWrite: resolveMonsterSpellcasting,
    imageFields: { image: "image_url" },
    create: {
      fields: {
        name: { type: "text", required: true },
        campaign_id: SHARED_CAMPAIGN_ID,
        monster_type: {
          type: "enum",
          values: MONSTER_TYPE,
          description: "Defaults to humanoid.",
        },
        size: {
          type: "enum",
          values: MONSTER_SIZE,
          description: "Defaults to medium.",
        },
        alignment: {
          type: "text",
          description: 'e.g. "chaotic evil". Defaults to unaligned.',
        },
        habitat: { type: "text" },
        lair_location_id: { type: "uuid" },
        // The column is NOT NULL DEFAULT '{}', so a monster can legitimately be
        // created as a name-only stub and statted later — but a stub renders as
        // an empty stat block, so the shape is spelled out rather than left to
        // a round trip through `get`.
        stat_block: {
          type: "json",
          shape:
            "{armor_class#,hit_points,speed,str#,dex#,con#,int#,wis#,cha#,challenge_rating}",
          check: monsterStatBlockProblem,
          // Prose in, structured out: the shape check above proved the fields'
          // types, and the parser's prose check decides what each action's
          // structure may claim. A `structured`/`defenses` the client sends back
          // from `get` is kept where it still holds.
          transform: (value) => structureStatBlock(value as ProseStatBlockFields),
          description:
            'hit_points is a dice expression ("8d8+16"), challenge_rating a string ("5", "1/2"). Optional: saving_throws as ONE string ("Dex +6, Wis +3"), skills as {"perception": "+3", "sleight_of_hand": "+6"}, senses, languages, damage_resistances/immunities/vulnerabilities and condition_immunities as comma-separated strings ("charmed, frightened"), special_abilities/actions/bonus_actions/reactions/legendary_actions/lair_actions (each [{name,description}]). Send PROSE: the server reads the attack bonus of each action, damage, save DC and recharge out of its description and stores the structured form, and turns the four modifier strings into a `defenses` object. A stat block read back with `get` (entries with `structured`, a `defenses` object) may be sent as it is; those are preserved where they still match the description. Spellcasting goes in `spellcasting` {ability: "INT"|"WIS"|"CHA", save_dc#, attack_bonus#, entries: [{frequency: "at will" | "3/day each" | "1st level (4 slots)", spells: ["Fireball", …]}]}, never in special_abilities or actions: give each spell\'s NAME exactly as published; the server matches it to a spell in the campaign\'s books or the DM\'s own spells, and lists any name it cannot match in a "Spells not in your library" special ability. A `get` returns `spell_ids` instead of names; send those back unchanged. On update the stat_block REPLACES the whole block, so send all of it. Omitted = an empty stat block.',
        },
        description: { type: "text" },
        notes: { type: "text", description: "DM-facing tactics and lair notes." },
        source: { type: "text", description: "Free text when hand-entered." },
        tags: { type: "text[]" },
      },
    },
  },
  spell: {
    type: "spell",
    label: "Spell",
    table: "spells",
    nameField: "name",
    summaryField: "school",
    searchFields: [
      "name",
      "description",
      "school",
      "casting_time",
      "range",
      "duration",
    ],
    extraListColumns: ["level", "school"],
    campaignScope: "shared",
    imageFields: { image: "image_url" },
    create: {
      fields: {
        name: { type: "text", required: true },
        campaign_id: SHARED_CAMPAIGN_ID,
        level: {
          type: "number",
          min: 0,
          max: 9,
          description: "0 for a cantrip. Defaults to 1.",
        },
        school: {
          type: "enum",
          values: SPELL_SCHOOL,
          description: "Defaults to evocation.",
        },
        casting_time: {
          type: "text",
          description: 'e.g. "Action", "Bonus Action", "1 Minute". Defaults to Action.',
        },
        range: { type: "text", description: 'e.g. "60 ft.", "Self", "Touch".' },
        duration: {
          type: "text",
          description: 'e.g. "Instantaneous", "1 hour".',
        },
        components: {
          type: "text[]",
          description: 'Any of "V", "S", "M".',
        },
        material: { type: "text", description: "The M component's material." },
        concentration: { type: "boolean" },
        ritual: { type: "boolean" },
        description: { type: "text" },
        higher_levels: { type: "text", description: "The At Higher Levels rider." },
        classes: {
          type: "text[]",
          description: 'Class names, e.g. ["Wizard", "Sorcerer"].',
        },
        attack_type: { type: "enum", values: SPELL_ATTACK_TYPE },
        save_attribute: { type: "enum", values: SAVE_ATTRIBUTE },
        save_effect: { type: "enum", values: SAVE_EFFECT },
        damage_rolls: DAMAGE_LIST,
        healing_dice: { type: "text", description: 'e.g. "2d4+2".' },
        aoe_shape: { type: "enum", values: AOE_SHAPE },
        aoe_size: { type: "text", description: 'e.g. "20 ft.".' },
        target_description: { type: "text" },
        source: { type: "text", description: "Free text when hand-entered." },
        tags: { type: "text[]" },
      },
    },
  },
  item: {
    type: "item",
    label: "Item",
    table: "items",
    nameField: "name",
    summaryField: "item_type",
    searchFields: ["name", "description", "item_type", "rarity"],
    extraListColumns: ["item_type", "rarity"],
    campaignScope: "shared",
    embedOnWrite: { fn: "embed-content", entity: "item" },
    prepareWrite: resolveItemWornSlot,
    imageFields: { image: "image_url", mundane: "mundane_image_url" },
    create: {
      fields: {
        name: { type: "text", required: true },
        campaign_id: SHARED_CAMPAIGN_ID,
        item_type: {
          type: "enum",
          values: ITEM_TYPE,
          description: "Defaults to gear.",
        },
        subtype: {
          type: "text",
          description: 'The concrete kind, e.g. "longsword", "chain mail".',
        },
        rarity: {
          type: "enum",
          values: ITEM_RARITY,
          description: "Defaults to mundane.",
        },
        requires_attunement: { type: "boolean" },
        attunement_requirements: {
          type: "text",
          description: 'e.g. "by a spellcaster".',
        },
        weight: { type: "number", description: "In pounds." },
        cost: { type: "text", description: 'A price as text in the campaign\'s coins, e.g. "50 gp".' },
        damage_rolls: DAMAGE_LIST,
        versatile_damage: {
          type: "text",
          description: 'Two-handed damage dice for a versatile weapon, e.g. "1d10".',
        },
        weapon_range: { type: "text", description: 'e.g. "80/320 ft.".' },
        properties: {
          type: "text[]",
          description: 'Weapon properties, e.g. ["finesse", "light"].',
        },
        mastery: {
          type: "enum",
          values: WEAPON_MASTERY,
          description: "2024 weapon mastery property (weapons only).",
        },
        armor: {
          type: "json",
          shape: ITEM_ARMOR_SHAPE,
          check: itemArmorProblem,
          description: ITEM_ARMOR_DESCRIPTION,
        },
        bases: {
          type: "json",
          shape: ITEM_BASES_SHAPE,
          check: itemBasesProblem,
          description: ITEM_BASES_DESCRIPTION,
        },
        mechanics: {
          type: "json",
          shape: ITEM_MECHANICS_SHAPE,
          check: itemMechanicsProblem,
          description: ITEM_MECHANICS_DESCRIPTION,
        },
        charges: {
          type: "number",
          description: "Max charges, or quantity for ammunition.",
        },
        recharge: {
          type: "json",
          shape: ITEM_RECHARGE_SHAPE,
          check: itemRechargeShapeProblem,
          description: ITEM_RECHARGE_DESCRIPTION,
        },
        is_arcane_focus: { type: "boolean" },
        worn_slot: {
          type: "enum",
          values: [...WORN_SLOTS, NO_WORN_SLOT],
          description: 'Where the item is worn on the paper doll, or "none" for nowhere. Left out on create, it is read from the name, type and tags.',
        },
        is_ration: {
          type: "boolean",
          description: "One unit is a day's food for one traveller (setting out draws one per day).",
        },
        description: { type: "text" },
        mundane_description: {
          type: "text",
          description: "What players see before the item is identified.",
        },
        curse_description: { type: "text" },
        dm_notes: { type: "text", description: "Never shown to players." },
        source: { type: "text", description: "Free text when hand-entered." },
        tags: { type: "text[]" },
      },
    },
  },
  location: {
    type: "location",
    label: "Location",
    table: "locations",
    nameField: "name",
    summaryField: "location_type",
    searchFields: ["name", "description", "notes", "player_summary"],
    extraListColumns: ["location_type", "parent_id"],
    campaignScope: "owned",
    embedOnWrite: { fn: "embed-content", entity: "location" },
    imageFields: { image: "image_url", map: "map_url" },
    create: {
      fields: {
        name: { type: "text", required: true },
        campaign_id: { type: "uuid" },
        parent_id: {
          type: "uuid",
          description:
            "Parent location, for nesting (e.g. a room inside a building).",
        },
        location_type: {
          type: "enum",
          values: LOCATION_TYPE,
          description: "Defaults to other.",
        },
        description: { type: "text" },
        notes: { type: "text" },
        player_summary: { type: "text", description: "Player-facing blurb." },
        tags: { type: "text[]" },
      },
    },
  },
  encounter: {
    type: "encounter",
    label: "Encounter",
    table: "encounters",
    nameField: "name",
    summaryField: "description",
    searchFields: ["name", "description"],
    extraListColumns: ["is_finished", "location_id"],
    campaignScope: "owned",
    create: {
      fields: {
        name: { type: "text", required: true },
        campaign_id: { type: "uuid" },
        location_id: { type: "uuid" },
        description: { type: "text" },
      },
    },
  },
  quest: {
    type: "quest",
    label: "Quest",
    table: "quests",
    nameField: "title",
    summaryField: "summary",
    searchFields: ["title", "summary", "description", "notes"],
    extraListColumns: ["status"],
    campaignScope: "owned",
    create: {
      fields: {
        title: { type: "text", required: true },
        campaign_id: { type: "uuid" },
        summary: { type: "text" },
        description: { type: "text" },
        status: {
          type: "enum",
          values: QUEST_STATUS,
          description: "Defaults to active.",
        },
        notes: { type: "text" },
        location_id: { type: "uuid" },
        giver_npc_id: { type: "uuid" },
        tags: { type: "text[]" },
      },
    },
  },
  faction: {
    type: "faction",
    label: "Faction",
    table: "factions",
    nameField: "name",
    summaryField: "faction_type",
    searchFields: ["name", "description", "faction_type", "alignment"],
    extraListColumns: ["faction_type", "alignment"],
    campaignScope: "owned",
    embedOnWrite: { fn: "embed-content", entity: "faction" },
    imageFields: { emblem: "emblem_url" },
    create: {
      fields: {
        name: { type: "text", required: true },
        campaign_id: { type: "uuid" },
        faction_type: {
          type: "text",
          description: "e.g. Guild, Cult, Government.",
        },
        description: { type: "text" },
        alignment: { type: "text" },
        tags: { type: "text[]" },
      },
    },
  },
  deity: {
    type: "deity",
    label: "Deity",
    table: "deities",
    nameField: "name",
    summaryField: "portfolio",
    searchFields: [
      "name",
      "titles",
      "portfolio",
      "description",
      "symbol",
      "alignment",
    ],
    extraListColumns: ["alignment", "pantheon_id"],
    campaignScope: "owned",
    imageFields: { portrait: "portrait_url" },
    create: {
      fields: {
        name: { type: "text", required: true },
        campaign_id: { type: "uuid", required: true },
        titles: {
          type: "text",
          description: 'Epithets, e.g. "The Morninglord".',
        },
        alignment: { type: "text" },
        symbol: { type: "text", description: "Holy symbol description." },
        portfolio: { type: "text", description: "What the deity governs." },
        description: { type: "text" },
        pantheon_id: { type: "uuid" },
        domains: { type: "text[]", description: "Cleric domains." },
        tags: { type: "text[]" },
      },
    },
  },
  canon: {
    type: "canon",
    label: "Canon entry",
    table: "canon_entries",
    nameField: "title",
    searchFields: ["title"],
    // How an entry ended and what it became are read here, not written: closing needs `closed_at` set and cleared
    // together with `closed_as`, which a field-by-field update cannot do (the table refuses either alone, 23514).
    extraListColumns: ["part", "knowledge", "premise_kind", "sort_order", "closed_as", "closed_at", "closed_note", "became_entry_id"],
    campaignScope: "owned",
    imageFields: { picture: "image_url" },
    create: {
      fields: {
        campaign_id: { type: "uuid", required: true },
        part: {
          type: "enum",
          values: CANON_CREATE_PART,
          required: true,
          description:
            "Where the entry belongs. Premise entries also need premise_kind; truths also need knowledge.",
        },
        title: {
          type: "text",
          required: true,
          description: "A one-line entry is its title (a truth, a theme, a line).",
        },
        body: { type: "text", description: "The pitch or a longer entry; plain text is accepted." },
        premise_kind: {
          type: "enum",
          values: PREMISE_KIND,
          description:
            "Only when part is premise. Lines are never suggested anywhere; veils happen off the page.",
        },
        knowledge: {
          type: "enum",
          values: KNOWLEDGE_MARK,
          description:
            "Only when part is truth: who knows it. Only truths marked all reach the AI generators.",
        },
        sort_order: { type: "number" },
        audience: {
          type: "enum",
          values: AUDIENCE_VALUES,
          description:
            "Who may read it: nobody (DM-only), party (every character, now and later) or members (only audience_members). Omit to keep it DM-only.",
        },
        audience_members: {
          type: "uuid[]",
          description: "The party members who may read it. Only with audience members, and then at least one.",
        },
        wants: { type: "text", description: "Only when part is force: what it wants, in one line." },
        clock_size: { type: "number", description: "Only when part is force: how many ticks fill its clock, 2 to 12." },
      },
    },
  },
  canon_force_step: {
    type: "canon_force_step",
    label: "Canon force step",
    table: "canon_force_steps",
    nameField: "title",
    searchFields: ["title"],
    extraListColumns: ["force_id", "sort_order", "reached_at"],
    campaignScope: "owned",
    create: {
      fields: {
        campaign_id: { type: "uuid", required: true },
        force_id: { type: "uuid", required: true, description: "The canon entry (part force) this step belongs to." },
        title: { type: "text", required: true, description: "What the force does next, in a line." },
        sort_order: { type: "number", description: "Its place in the force's steps, from 0." },
      },
    },
  },
  canon_clue: {
    type: "canon_clue",
    label: "Canon clue",
    table: "canon_clues",
    nameField: "title",
    searchFields: ["title"],
    extraListColumns: ["secret_id", "sort_order", "found_at"],
    campaignScope: "owned",
    create: {
      fields: {
        campaign_id: { type: "uuid", required: true },
        secret_id: { type: "uuid", required: true, description: "The canon entry (part secret) this clue points at." },
        title: { type: "text", required: true, description: "The clue, in a line the party can find." },
        location_id: { type: "uuid", description: "Where it lies: a place. At most one of location_id, npc_id and quest_beat_id." },
        npc_id: { type: "uuid", description: "Where it lies: a person." },
        quest_beat_id: { type: "uuid", description: "Where it lies: a quest beat." },
        sort_order: { type: "number" },
      },
    },
  },
  pantheon: {
    type: "pantheon",
    label: "Pantheon",
    table: "pantheons",
    nameField: "name",
    summaryField: "description",
    searchFields: ["name", "description"],
    campaignScope: "owned",
    imageFields: { emblem: "emblem_url" },
    create: {
      fields: {
        name: { type: "text", required: true },
        campaign_id: { type: "uuid", required: true },
        description: { type: "text" },
        tags: { type: "text[]" },
      },
    },
  },
  trap: {
    type: "trap",
    label: "Trap",
    table: "traps",
    nameField: "name",
    summaryField: "effect_description",
    // `description` and `notes` are JSONB on traps — excluded from text search.
    searchFields: ["name", "effect_description", "trap_type", "trigger_type"],
    extraListColumns: ["trap_type", "cr"],
    campaignScope: "shared",
    imageFields: { image: "image_url" },
    create: {
      fields: {
        name: { type: "text", required: true },
        campaign_id: SHARED_CAMPAIGN_ID,
        trap_type: {
          type: "enum",
          values: TRAP_TYPE,
          description: "Defaults to Mechanical.",
        },
        cr: {
          type: "text",
          description: 'Challenge rating as a string, e.g. "5", "1/4".',
        },
        trigger_type: { type: "enum", values: TRAP_TRIGGER },
        detection_dc: { type: "number" },
        disarm_dc: { type: "number" },
        effect_description: {
          type: "text",
          description: "What the trap does when it fires — the short mechanical summary.",
        },
        save_type: { type: "enum", values: SAVE_ATTRIBUTE },
        save_dc: { type: "number" },
        attack_bonus: { type: "number" },
        damage_entries: DAMAGE_LIST,
        damage_immunities: {
          type: "text[]",
          description: "Defaults to poison + psychic (a trap is an object).",
        },
        reset_type: {
          type: "enum",
          values: TRAP_RESET_TYPE,
          description: "Defaults to None.",
        },
        trap_hp: { type: "number" },
        trap_ac: { type: "number" },
        description: { type: "text", description: "Flavour text, lore, appearance." },
        notes: { type: "text", description: "DM-facing notes." },
        tags: { type: "text[]" },
      },
    },
  },
  puzzle: {
    type: "puzzle",
    label: "Puzzle",
    table: "puzzle_rooms",
    nameField: "name",
    summaryField: "puzzle_type",
    searchFields: [
      "name",
      "description",
      "solution",
      "success_outcome",
      "failure_consequence",
      "read_aloud",
    ],
    extraListColumns: ["puzzle_type", "difficulty"],
    campaignScope: "owned",
    imageFields: { image: "image_url" },
    create: {
      fields: {
        name: { type: "text", required: true },
        campaign_id: { type: "uuid" },
        puzzle_type: {
          type: "text",
          description: "e.g. Logic, Riddle, Mechanical. Defaults to Logic.",
        },
        difficulty: {
          type: "text",
          description: "e.g. Easy, Medium, Hard. Defaults to Medium.",
        },
        description: { type: "text" },
        solution: { type: "text" },
        success_outcome: { type: "text" },
        failure_consequence: { type: "text" },
        read_aloud: {
          type: "text",
          description: "Boxed text to read to players.",
        },
        notes: { type: "text" },
        tags: { type: "text[]" },
      },
    },
  },
  note: {
    type: "note",
    label: "Note",
    table: "notes",
    nameField: "title",
    searchFields: ["title", "content"],
    // The session's number and title read through the notes.session_id link;
    // rows carry them as `session: { number, title }` (null when unlinked).
    extraListColumns: ["session:campaign_sessions!notes_session_id_fkey(number,title)"],
    campaignScope: "owned",
    embedOnWrite: { fn: "embed-content", entity: "note" },
    createStep: "note_recap",
    create: {
      fields: {
        title: { type: "text", required: true },
        campaign_id: { type: "uuid" },
        content: { type: "text" },
        session_id: {
          type: "uuid",
          description: "Id of an existing session in the campaign this note was written during. The session's number is read from the session itself.",
        },
        tags: { type: "text[]" },
      },
    },
  },
  rule: {
    type: "rule",
    label: "Rule",
    table: "rules",
    nameField: "title",
    summaryField: "category",
    // `content` is JSONB on rules — excluded from text search.
    searchFields: ["title", "category"],
    extraListColumns: ["category"],
    campaignScope: "shared",
    create: {
      fields: {
        title: { type: "text", required: true },
        campaign_id: SHARED_CAMPAIGN_ID,
        content: { type: "text", description: "The rule text itself." },
        category: { type: "enum", values: RULE_CATEGORY },
        is_player_visible: {
          type: "boolean",
          description: "Publishes the rule to the player portal. Defaults to false.",
        },
        tags: { type: "text[]" },
        // `tracker` (the per-character exhaustion/sanity/hunger meter a custom
        // rule can carry) is deliberately not writable: it is a nested config of
        // levels, thresholds, triggers and DM buttons that drives live player
        // state, and it has a purpose-built editor. Nothing about it is
        // transcribable from a source the way the rule text is.
        // Its levels hold the engine's own effects (`PassiveEffect`s), which change every roll, speed, armor class and hit point
        // maximum of a character standing at that level (#911 wave 7), so a wrong one is a wrong number at the table, not a typo.
      },
    },
  },
  party_member: {
    type: "party_member",
    label: "Party Member",
    table: "party_members",
    nameField: "name",
    // A character's class is its `character_classes` rows, which no column of this table holds: they are embedded and the
    // snippet is worked out from them. `search` matches a class name through `searchChildren`.
    readEmbed: "classes:character_classes!character_classes_party_member_id_fkey(class_name,subclass_name,levels,is_primary,sort_order)",
    summaryFrom: (row) => classLabel(row.classes as ClassLabelRow[] | null, { subclass: true }) || null,
    searchFields: [
      "name",
      "player_name",
      "notes",
      "personality_traits",
      "ideals",
      "bonds",
      "flaws",
    ],
    searchChildren: { table: "character_classes", parentColumn: "party_member_id", fields: ["class_name", "subclass_name"] },
    extraListColumns: ["level"],
    // A character's level, proficiency bonus, held levels and level records are derived (from its class rows and its
    // `level_grants`), so `*` does not carry them.
    computedColumns: ["level", "proficiency_bonus", "unspent_levels", "level_choices"],
    campaignScope: "owned",
    imageFields: { portrait: "portrait_url" },
    // A new character is a classless level 1 as in the web: the database grants its first level, and the player picks the class in the app.
    refusedFields: {
      create: {
        class: CLASS_CREATE_REFUSAL,
        subclass: CLASS_CREATE_REFUSAL,
        level: CLASS_CREATE_REFUSAL,
      },
      update: {
        class: CLASS_CHANGE_REFUSAL,
        subclass: CLASS_CHANGE_REFUSAL,
        level: LEVEL_CHANGE_REFUSAL,
        ruleset:
          "A character's rules edition is fixed when it is created, because its class is pinned to that edition's definition. Create a new character to use the other edition.",
      },
    },
    create: {
      fields: {
        name: { type: "text", required: true },
        ruleset: {
          type: "enum",
          values: ["2014", "2024"],
          required: true,
          description:
            "The rules edition the character is built under. Decide this first and state it; it is never defaulted from the campaign.",
        },
        campaign_id: { type: "uuid" },
        player_name: { type: "text", description: "The human at the table." },
        subrace: { type: "text" },
        alignment: { type: "text" },
        deity: { type: "text" },
        experience_points: { type: "number" },
        max_hp: { type: "number", description: "Defaults to 10." },
        current_hp: { type: "number", description: "Defaults to 10." },
        temp_hp: { type: "number" },
        speed: { type: "number", description: "In feet. Defaults to 30." },
        initiative_bonus: { type: "number" },
        str: { type: "number", description: "Ability score, not modifier. Defaults to 10." },
        dex: { type: "number" },
        con: { type: "number" },
        int: { type: "number" },
        wis: { type: "number" },
        cha: { type: "number" },
        saving_throw_proficiencies: {
          type: "text[]",
          description: 'Lowercase ability keys, e.g. ["str", "con"].',
        },
        tool_proficiencies: { type: "text[]" },
        languages: { type: "text[]" },
        age: { type: "text" },
        gender: { type: "text" },
        pronouns: { type: "text" },
        physical_description: { type: "text" },
        personality_traits: { type: "text" },
        ideals: { type: "text" },
        bonds: { type: "text" },
        flaws: { type: "text" },
        notes: { type: "text" },
        // Not writable: `skill_proficiencies`, `spell_slots_used`, `temporary_spell_slots` (`spell_slots` is a computed field:
        // the database derives the maxima from the class rows and nothing writes it), `resources_used` (spent feature uses, written by `use_resource`),
        // `class_choices`, `level_choices` (a computed field of `level_grants`), `custom_attacks`, `wildshape_state`.
        // These are live sheet state the runner and the level-up flow own, and a
        // blind overwrite of one desynchronises a character mid-session.
        // `owner_user_id`/`is_dm_managed` are likewise UI-only — they decide who
        // controls the sheet, which is a sharing decision, not a data one.
      },
    },
  },
  npc_memory: {
    type: "npc_memory",
    label: "NPC Memory",
    table: "npc_memories",
    nameField: "body",
    summaryField: "kind",
    searchFields: ["body"],
    extraListColumns: ["npc_id", "kind", "keystone", "session_id", "created_at"],
    campaignScope: "owned",
    createStep: "npc_memory_session",
    // A memory the DM writes through the MCP is written by hand, so it is pinned unless they say otherwise (#1021).
    // A column default cannot do it: the table's default is false, for the memories an AI writes.
    prepareWrite: (_ctx, fields, existing) => Promise.resolve(existing === null ? { ...fields, keystone: fields.keystone ?? true } : fields),
    refusedFields: {
      create: { campaign_id: MEMORY_CAMPAIGN_REFUSAL },
      update: { campaign_id: MEMORY_CAMPAIGN_REFUSAL },
    },
    create: {
      fields: {
        npc_id: { type: "uuid", required: true },
        kind: {
          type: "enum",
          values: NPC_MEMORY_KINDS,
          required: true,
          description:
            "revealed = the NPC told the party something; learned = the party told the NPC; promise = a promise made either way; deceived = a lie the NPC told and the party believed (or the reverse); attitude = how the NPC's stance toward the party shifted; event = anything else that happened between them.",
        },
        body: { type: "text", required: true, description: "One short line, max 1000 characters." },
        session_id: { type: "uuid", description: "The session it belongs to. Omitted, it is filed under the running session, or under none when no session is running." },
        party_member_ids: { type: "uuid[]", description: "Who was present." },
        keystone: {
          type: "boolean",
          description: "Always sent to the character, however old. Defaults to true here, since you are writing it by hand; false lets it age into the character's summary.",
        },
        audience: {
          type: "enum",
          values: AUDIENCE_VALUES,
          description:
            "Who can read this line on their People page: nobody (DM-only), party (every character, now and later) or members (only audience_members). Omit to keep it DM-only.",
        },
        audience_members: {
          type: "uuid[]",
          description: "The party members who can read it. Only with audience members, and then at least one.",
        },
        secret_entity_type: {
          type: "enum",
          values: SECRET_ENTITY_TYPES,
          description: SECRET_REF_DESCRIPTION,
        },
        secret_entity_id: { type: "uuid", description: SECRET_REF_DESCRIPTION },
        secret_id: { type: "uuid", description: SECRET_REF_DESCRIPTION },
      },
    },
  },
};

/** All exposed type keys — used to build tool input enums. */
export const ENTITY_TYPES = Object.keys(ENTITY_REGISTRY);

/** Type keys that support `create`/`update` (i.e. declare a `create` block). */
export const CREATABLE_TYPES = ENTITY_TYPES.filter(
  (t) => ENTITY_REGISTRY[t].create,
);

/** Type keys that expose at least one image via `get_image`. */
export const IMAGEABLE_TYPES = ENTITY_TYPES.filter(
  (t) => ENTITY_REGISTRY[t].imageFields,
);

/** Union of every `which` image selector across imageable types (for the tool enum). */
export const IMAGE_WHICH_VALUES = [
  ...new Set(
    IMAGEABLE_TYPES.flatMap((t) => Object.keys(ENTITY_REGISTRY[t].imageFields!)),
  ),
];

/**
 * Compact per-type image reference for the `get_image` tool description,
 * generated from the registry so it never drifts. The first `which` listed for
 * a type is its default.
 */
export function describeImageFields(): string {
  return IMAGEABLE_TYPES.map(
    (t) => `${t}: ${Object.keys(ENTITY_REGISTRY[t].imageFields!).join(", ")}`,
  ).join("\n");
}

/** The type marker a field carries in `describeCreatableFields` output. */
function fieldMarker(f: FieldDef): string {
  switch (f.type) {
    case "enum":
      return f.values ? `(${f.values.join("|")})` : "";
    case "text[]":
      return "[]";
    case "uuid[]":
      return "[uuid]";
    case "uuid":
      return "";
    case "number":
      return f.min !== undefined && f.max !== undefined ? `#${f.min}-${f.max}` : "#";
    case "boolean":
      return "?";
    case "json":
      return f.shape ?? "{}";
    case "text":
      return "";
  }
}

/**
 * Per-type writable-field reference for the `create`/`update` tool
 * descriptions, generated from the registry so it never drifts. Each type gets
 * a signature line, followed by an indented note for every field that declares
 * one. Markers: `*` required · `[]` string array · `[uuid]` id array ·
 * `#` number (`#0-9` when bounded) · `?` boolean · `(a|b)` enum values ·
 * `{…}` JSON shape.
 *
 * The notes are not decoration — they carry the defaults and the units
 * (ability score vs. modifier, pounds, dice expression) that decide whether a
 * transcribed row is right or subtly wrong, and until they were rendered here
 * they were written into the registry and shown to nobody.
 */
export function describeCreatableFields(): string {
  return CREATABLE_TYPES.map((t) => {
    const fields = Object.entries(ENTITY_REGISTRY[t].create!.fields);
    const signature = fields
      .map(([name, f]) => `${name}${fieldMarker(f)}${f.required ? "*" : ""}`)
      .join(", ");
    const notes = fields
      .filter(([, f]) => f.description)
      .map(([name, f]) => `  ${name} — ${f.description}`);
    return [`${t}: ${signature}`, ...notes].join("\n");
  }).join("\n");
}

/** Lightweight column list for list/search rows (keeps heavy JSONB out). */
/** The select that reads a whole row of this type: every column, plus its `readEmbed`. */
export function fullColumns(def: EntityDef): string {
  return ["*", ...(def.computedColumns ?? []), ...(def.readEmbed ? [def.readEmbed] : [])].join(",");
}

export function listColumns(def: EntityDef): string {
  const cols = new Set<string>(["id", def.nameField]);
  if (def.summaryField) cols.add(def.summaryField);
  for (const c of def.extraListColumns ?? []) cols.add(c);
  if (def.readEmbed) cols.add(def.readEmbed);
  // Every exposed table carries campaign_id — on a "shared" one a null value is
  // itself the answer to "which campaign is this in?", so it is always listed.
  cols.add("campaign_id");
  cols.add("updated_at");
  return [...cols].join(",");
}
