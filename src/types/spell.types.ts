import type { Json, Tables } from "./database.generated.ts";
import type { RulesetKey } from "./ruleset.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";
import { ordinal } from "../lib/ordinal.ts";

/** The conditions of the rules, by their book names. Both editions use these names. */
export const CONDITION_NAMES = [
  "Blinded", "Charmed", "Deafened", "Frightened", "Grappled", "Incapacitated", "Invisible", "Paralyzed", "Petrified",
  "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious",
] as const;
export type ConditionName = (typeof CONDITION_NAMES)[number];

export const ABILITIES = ["STR", "DEX", "CON", "INT", "WIS", "CHA"] as const;
export type Ability = (typeof ABILITIES)[number];

export type CuratedSpellCondition = {
  /**
   * `condition`: the spell imposes one or more named conditions in a way the fields below say completely.
   * `no_condition`: it imposes none of the named conditions.
   * `not_simple`: it imposes one, but not in a way these fields can say (it depends on a choice, on hit points, on
   * a table, on the creature's kind beyond what `only_kinds` holds, or it changes over the turns). Left to the table.
   */
  verdict: "condition" | "no_condition" | "not_simple";
  /** Every condition imposed together by the one cast. Empty unless the verdict is `condition`. */
  conditions: ConditionName[];
  /**
   * Whether it stops those it affects from casting, which no named condition says: `verbal` for a spell that
   * allows no sound or no speech (Silence), `all` for one that allows no spellcasting at all. Null for neither.
   * It is what makes a spell worth more against a wizard than a fighter, so a caster can be told whom to aim it at.
   */
  stops_casting: "verbal" | "all" | null;
  /**
   * Whether the text also sets the speed of those it affects to 0 for as long as the condition lasts, where the
   * condition itself does not (Hypnotic Pattern: Charmed, Incapacitated, "and has a speed of 0"). False when the
   * text does not say so, and for conditions that already stop movement by the rules.
   */
  speed_zero: boolean;
  /** What must happen for the condition to land. */
  applies: "failed_save" | "hit" | "automatic" | null;
  /** The saving throw that avoids it; null when `applies` is not `failed_save`. */
  save_ability: Ability | null;
  /** Whom one cast can affect at the spell's own level. `count` is null for an area. */
  targets: { kind: "one" | "several" | "area" | "self"; count: number | null; more_per_slot_above: number } | null;
  /** The creature kinds it is limited to, lower case, as the text names them ("humanoid"); empty for any creature. */
  only_kinds: string[];
  /** How long it lasts at most. `concentration` is the spell's own. Rounds and minutes are the common cases. */
  duration: { unit: "instant" | "round" | "minute" | "hour" | "until_dispelled" | "special"; amount: number | null; concentration: boolean } | null;
  /**
   * The creature is taken out of the fight while it lasts and comes back where it was (Banishment). Only ever set
   * by a ruling, never by a reading: no named condition says it. Absent means it stays where it is.
   */
  leaves_play?: boolean;
  /** A later save that can end it, and when it is made; null when nothing but the duration ends it. */
  repeat_save: { when: "end_of_its_turn" | "start_of_its_turn" | "when_damaged" | "as_an_action"; ability: Ability } | null;
  /**
   * Harm that ends the condition early. `by_casters_side`: "until you or your allies/companions damage or harm it"
   * (2024 Charm Monster, 2014 Charm Person). `by_anyone`: "until it takes any damage". Absent and null mean the same:
   * it does not end that way, so entries written before this field stay valid.
   */
  ends_when_harmed?: "by_casters_side" | "by_anyone" | null;
  /**
   * The creature may spend its action on an ability check to get free (SRD 5.1 Black Tentacles: "A creature restrained by
   * the tentacles can use its action to make a Strength or Dexterity check (its choice) against your spell save DC. On a
   * success, it frees itself."; 2024: "a Strength (Athletics) check"). `abilities` are the ones the creature chooses
   * between; `skill` is set when the text names one for the check. The DC is always the caster's spell save DC, so it is
   * not stored, and the check always costs the bearer's action (the only form the texts use). Absent and null mean the
   * same: it cannot be ended that way.
   */
  break_free?: { abilities: Ability[]; skill: "athletics" | "acrobatics" | null } | null;
  /**
   * While the condition lasts the creature must spend its turns getting away from the caster (SRD 5.1 Fear: "While
   * frightened by this spell, a creature must take the Dash action and move away from you by the safest available route on
   * each of its turns, unless there is nowhere to move."; Turn Undead: "must spend its turns trying to move as far away from
   * you as it can"). It may still break free of something that holds it. Absent and false mean the same: nothing forces it.
   */
  must_flee?: boolean;
  /** One sentence copied word for word from the spell's description: the one that says the condition is imposed. */
  evidence: string;
};

export const SPELL_SCHOOLS = [
  "abjuration",
  "conjuration",
  "divination",
  "enchantment",
  "evocation",
  "illusion",
  "necromancy",
  "transmutation",
] as const;

export type SpellSchool = (typeof SPELL_SCHOOLS)[number];

export const SPELL_CLASSES = [
  "Artificer",
  "Bard",
  "Cleric",
  "Druid",
  "Paladin",
  "Ranger",
  "Sorcerer",
  "Warlock",
  "Wizard",
  "Fighter (Eldritch Knight)",
  "Rogue (Arcane Trickster)",
] as const;

export const SPELL_COMPONENTS = ["V", "S", "M"] as const;

export const AOE_SHAPES = ["sphere", "cone", "line", "cylinder", "cube", "emanation"] as const;
export const ATTACK_TYPES = [
  { value: "ranged_spell", label: "Ranged Spell Attack" },
  { value: "melee_spell", label: "Melee Spell Attack" },
  { value: "save", label: "Saving Throw" },
  { value: "automatic", label: "Automatic (no roll)" },
  { value: "none", label: "None / Utility" },
] as const;

export const SAVE_ATTRIBUTES = ["STR", "DEX", "CON", "INT", "WIS", "CHA"] as const;

export const SAVE_EFFECTS = [
  { value: "half", label: "Half damage on save" },
  { value: "negates", label: "No effect on save" },
  { value: "special", label: "Special" },
] as const;
export type SpellComponent = (typeof SPELL_COMPONENTS)[number];

// Casting time options (stored as plain text in DB for flexibility)
export const CASTING_TIME_OPTIONS = [
  { value: "Action", label: "Action" },
  { value: "Bonus Action", label: "Bonus Action" },
  { value: "Reaction", label: "Reaction" },
  { value: "1 Minute", label: "1 Minute" },
  { value: "10 Minutes", label: "10 Minutes" },
  { value: "1 Hour", label: "1 Hour" },
  { value: "8 Hours", label: "8 Hours" },
  { value: "24 Hours", label: "24 Hours" },
  { value: "Special", label: "Special" },
];

// Duration options
export const DURATION_OPTIONS = [
  { value: "Instantaneous", label: "Instantaneous" },
  { value: "Until Dispelled", label: "Until Dispelled" },
  { value: "1 Round", label: "1 Round" },
  {
    value: "Concentration, up to 1 minute",
    label: "Concentration, up to 1 minute",
  },
  {
    value: "Concentration, up to 10 minutes",
    label: "Concentration, up to 10 minutes",
  },
  {
    value: "Concentration, up to 1 hour",
    label: "Concentration, up to 1 hour",
  },
  {
    value: "Concentration, up to 8 hours",
    label: "Concentration, up to 8 hours",
  },
  { value: "1 Minute", label: "1 Minute" },
  { value: "10 Minutes", label: "10 Minutes" },
  { value: "1 Hour", label: "1 Hour" },
  { value: "8 Hours", label: "8 Hours" },
  { value: "24 Hours", label: "24 Hours" },
  { value: "7 Days", label: "7 Days" },
  { value: "30 Days", label: "30 Days" },
  { value: "Special", label: "Special" },
];

// Range options
export const RANGE_OPTIONS = [
  { value: "Self", label: "Self" },
  { value: "Touch", label: "Touch" },
  { value: "5 ft.", label: "5 ft." },
  { value: "10 ft.", label: "10 ft." },
  { value: "30 ft.", label: "30 ft." },
  { value: "60 ft.", label: "60 ft." },
  { value: "90 ft.", label: "90 ft." },
  { value: "120 ft.", label: "120 ft." },
  { value: "150 ft.", label: "150 ft." },
  { value: "300 ft.", label: "300 ft." },
  { value: "500 ft.", label: "500 ft." },
  { value: "1 mile", label: "1 mile" },
  { value: "Sight", label: "Sight" },
  { value: "Unlimited", label: "Unlimited" },
  { value: "Special", label: "Special" },
];

export type HigherLevelDamage = {
  /** Dice added per slot level above the spell's base level, e.g. "1d6". */
  dice_per_level: string;
  /** Damage type, or null to inherit from the base damage roll. */
  type: string | null;
};

export type SpellOutcome = "automatic" | "hit" | "critical_hit" | "miss" | "failed_save" | "successful_save" | "careful_save";

export type StructuredSpellEffect = {
  id: string;
  phase: "cast" | "impact" | "turn_start" | "turn_end" | "repeat";
  outcome: SpellOutcome;
  target: { type: string | null; count: number | null };
  kind: "damage" | "healing" | "condition" | "text";
  dice: string | null;
  multiplier: number;
  damageType: string | null;
  condition: string | null;
  description: string | null;
  scaling: { mode: "slot" | "character_level"; interval?: number; dice: string } | null;
  /** An explicit numeric bonus or the caster's spellcasting ability modifier. */
  modifier?: number | "spellcasting_ability" | null;
  /**
   * Several rays, darts or beams from one cast (Scorching Ray, Magic Missile,
   * Eldritch Blast), each aimed on its own. Stored with its scaling;
   * `effectsForCast` resolves it to the count for this cast and drops the scaling.
   * An attack instance (outcome "hit") rolls its own damage; automatic instances
   * strike together and share one roll (PHB "Damage Rolls").
   */
  instances?: SpellEffectInstances | null;
  /** The caster picks the damage type at cast (Chromatic Orb, Spirit Guardians); `damageType` is null then. */
  damageTypeChoices?: string[] | null;
  /**
   * What a healing effect ends in the creature it restores (Heal: "Blinded", "Deafened", and "Poisoned" in 2024). A name that is an
   * app condition is removed; any other (Heal 2014's "diseases") is left to the table, and the fight's line says so. Healing only.
   */
  ends?: string[] | null;
  /**
   * The creature kinds a healing effect does nothing for, lower case ("undead", "construct": the 2014 texts of Cure Wounds, Healing Word,
   * Heal and the mass spells). Absent: the fight reads it from the edition (`healExcludedKinds`); an empty list says nobody is excluded.
   */
  unaffected?: string[] | null;
  /**
   * A pool of hit points the caster divides as they choose among any number of creatures (Mass Heal: 700) instead of rolling `dice`.
   * Healing only; the fight shares it out down first, then the lowest, each to full or to the pool's end.
   */
  pool?: number | null;
  /** The creature regains all its hit points instead of rolling `dice` (Power Word Heal, SRD 5.2). Healing only; `dice` is null then. */
  full?: boolean | null;
  /**
   * What the spell gives each creature it targets for its duration (Bless: "1d4" on attack rolls and saving throws; Shield of
   * Faith: +2 armour class). Carried on a `text` effect, so a reader that does not know it shows the effect's words. The fight
   * puts it on each target as a condition named after the spell (`AppliedCondition.grants`). Null or absent: not a boon.
   */
  grants?: SpellGrants | null;
  /**
   * The spell is a Reaction that stops another creature's spell as it is cast (Counterspell): a fight asks it when a hostile creature
   * within `rangeFeet` casts a leveled spell, never by the spell's name or prose. Carried on a `text` effect. Null or absent: not one.
   */
  counters?: { rangeFeet: number } | null;
};

export interface SpellGrants {
  attack?: string;
  save?: string;
  ac?: number;
  /** How long it lasts, in rounds (a minute is 10). */
  rounds: number;
  /** One more creature for each slot level above the spell's (Bless); 0 or absent for none. */
  morePerSlot?: number;
  /**
   * The spell is a Reaction taken when the bearer is hit by an attack (Shield): a fight casts it from the roll to hit, not as a turn's
   * cast, and it lasts until the start of the bearer's next turn (the condition's own end), not `rounds`.
   */
  reaction?: "when_hit";
}

export interface SpellEffectInstances {
  /** What one instance is called in the text: "ray", "dart", "beam". */
  noun: string;
  /** Instances at the spell's own level and the caster's first character level. */
  count: number;
  /** Extra instances per slot level above the spell's level (Magic Missile: 1). */
  perSlotAbove?: number;
  /** From this character level on, this many instances (Eldritch Blast: 5 → 2, 11 → 3, 17 → 4). */
  byCharacterLevel?: Array<{ level: number; count: number }>;
}

/** One row of `browse_spells`: just what a spell card paints. `is_shared` is a
 *  library row, or a custom row copied from the library (`source_record_key`). */
export interface SpellBrowseRow {
  id: string;
  name: string;
  level: number;
  school: SpellSchool;
  ritual: boolean;
  casting_time: string;
  range: string;
  components: string[];
  concentration: boolean;
  classes: string[];
  tags: string[];
  source: string | null;
  source_title: string | null;
  source_url: string | null;
  /** The card's art, resolved like the detail page's: the caller's override,
   *  then canonical library art, then the row's own. */
  image_url: string | null;
  image_focal_point: { x: number; y: number } | null;
  is_shared: boolean;
  /** The caller owns the row. Library rows and other members' custom spells
   *  (a player reads their DM's) are not own, so cannot be edited or re-scoped. */
  is_own: boolean;
}

type SpellRow = Tables<"spells">;
type LibrarySpellRow = Tables<"library_spells">;

/** Columns this file narrows (a check-constrained text column into its union, a jsonb column into its shape). */
type SpellNarrowed =
  | "school"
  | "damage_rolls"
  | "higher_level_damage"
  | "condition_effect"
  | "image_focal_point"
  | "ai_provenance"
  | "ruleset"
  | "provenance"
  | "conceptual_key"
  | "source_document_key"
  | "source_record_key";

/** Columns a hand-built `Spell` may leave out; the database returns them as `null` or a default. */
type SpellLoose =
  | "conceptual_key"
  | "source_document_key"
  | "source_record_key"
  | "source_revision"
  | "source_license"
  | "image_focal_point"
  | "ai_provenance"
  | "ruleset"
  | "provenance"
  | "condition_effect";

/**
 * A spell as the app holds it: the `spells` row (a DM's own), or a `library_spells` row, which also carries the
 * structured-mechanics columns (`effects`, `casting_options`, ...) a custom spell has none of.
 *
 * What the columns mean beyond their type:
 * - `campaign_id`: null = universal/library; set = exclusive to that campaign.
 * - `level`: 0 = cantrip, 1-9.
 * - `casting_time`: from CASTING_TIME_OPTIONS or custom.
 * - `range`: from RANGE_OPTIONS or custom.
 * - `material`: material component description.
 * - `duration`: from DURATION_OPTIONS or custom.
 * - `attack_type`: ranged_spell | melee_spell | save | automatic | none.
 * - `save_effect`: half | negates | special.
 * - `target_description`: e.g. "one creature you can see within range", "up to three creatures"
 * - `aoe_size`: e.g. "20 ft. radius"
 * - `source`: open5e document slug, used for filtering.
 * - `source_title`: human-readable document title ("Deep Magic 5e")
 * - `source_url`: link to the product/document page.
 * - `open5e_import`: internal flag — not shown in UI.
 * - `mechanics_reviewed`: Structured mechanics stay advisory until this flag is explicitly reviewed.
 * - `image_url`: optional art for card printing.
 */
export type Spell = Omit<SpellRow, SpellNarrowed | SpellLoose> &
  Partial<Pick<SpellRow, Exclude<SpellLoose, SpellNarrowed>>> &
  Partial<Pick<LibrarySpellRow, "effect_schema_version" | "mechanics_reviewed">> & {
    school: SpellSchool;
    /** e.g. [{dice:"8d6",type:"fire"}] */
    damage_rolls: import("../systems/dnd5e/dice/damageExpression.ts").DamageRoll[] | null;
    /** Machine-readable damage scaling: dice added per slot level above base. */
    higher_level_damage: HigherLevelDamage | null;
    /** Edition-independent identity for matching equivalent content across rulesets. */
    conceptual_key?: string | null;
    ruleset?: "2014" | "2024" | null;
    source_document_key?: string | null;
    source_record_key?: string | null;
    provenance?: Record<string, Json | undefined>;
    casting_options?: Array<Record<string, unknown>> | null;
    effects?: StructuredSpellEffect[] | null;
    /** What the spell does to a creature besides damage (#1021 step C); null or absent: nobody has read it for this. */
    condition_effect?: SpellConditionEffect | null;
    image_focal_point?: { x: number; y: number } | null;
    ai_provenance?: AiProvenance | null;
  };

/** A condition reading as stored: the entry without the sentence that proved it. */
export type SpellConditionEffect = Omit<CuratedSpellCondition, "evidence">;

export type SpellInsert = Omit<Spell, "id" | "user_id" | "created_at" | "updated_at" | "campaign_id"> & { campaign_id?: string | null };
/** A DM's own spell: the structured-mechanics columns belong to `library_spells`; `spells` has none of them. */
export type CustomSpellInsert = Omit<SpellInsert, "effect_schema_version" | "mechanics_reviewed" | "casting_options" | "effects">;
export type SpellUpdate = Partial<CustomSpellInsert>;

// ── Max prepared spells ───────────────────────────────────────────────────────
/**
 * `levels_spent` is the levels given to classes, not the character's level: a level not yet spent prepares nothing.
 * DB-driven max prepared calculation using class data from system_classes / custom_classes.
 * Falls back to the static getMaxPrepared() when classData is unavailable.
 */
export function computeMaxPrepared(
  member: { levels_spent: number; int: number; wis: number; cha: number } | null,
  classData: { caster_type: string; prepared_ability: string | null; prepared_divisor: number | null } | null,
  fallbackCls: string,
): number | null {
  if (!member) return null;
  if (classData && (classData.caster_type === "prepared" || classData.caster_type === "spellbook") && classData.prepared_ability && classData.prepared_divisor) {
    const score = member[classData.prepared_ability as "int" | "wis" | "cha"];
    return Math.max(1, Math.floor((score - 10) / 2) + Math.floor(member.levels_spent / classData.prepared_divisor));
  }
  return getMaxPrepared(member, fallbackCls);
}

/** Returns the maximum number of spells a character can have prepared, or null for known casters. */
export function getMaxPrepared(
  member: { levels_spent: number; int: number; wis: number; cha: number } | null,
  cls: string,
): number | null {
  if (!member) return null;
  const mod = (score: number) => Math.floor((score - 10) / 2);
  switch (cls) {
    case "Cleric":    return Math.max(1, mod(member.wis) + member.levels_spent);
    case "Druid":     return Math.max(1, mod(member.wis) + member.levels_spent);
    case "Paladin":   return Math.max(1, mod(member.cha) + Math.floor(member.levels_spent / 2));
    case "Artificer": return Math.max(1, mod(member.int) + Math.floor(member.levels_spent / 2));
    case "Wizard":    return Math.max(1, mod(member.int) + member.levels_spent);
    default:          return null;
  }
}

// ── Caster types ──────────────────────────────────────────────────────────────
// prepared: Cleric, Druid, Paladin, Artificer — access full class list, no learning required
// known:    Sorcerer, Warlock, Bard, Ranger — learn a fixed number, always prepared once known
// spellbook:Wizard — copy spells to spellbook, then prepare a subset each day
// none:     non-caster or subclass caster (Fighter EK, Rogue AT, Monk, etc.)
export type CasterType = "prepared" | "known" | "spellbook" | "none";

/**
 * Cantrip damage multiplier per 5e rules: +1 die at character levels 5, 11, 17.
 * Uses total character level (sum of all class levels for multiclass characters).
 */
export function cantripDiceMultiplier(totalLevel: number): 1 | 2 | 3 | 4 {
  if (totalLevel >= 17) return 4;
  if (totalLevel >= 11) return 3;
  if (totalLevel >= 5) return 2;
  return 1;
}

export type InnateSourceType = 'class' | 'racial' | 'feat' | 'item' | 'other';
export type InnateResetsOn = 'long_rest' | 'short_rest';

/**
 * What the columns mean beyond their type:
 * - `always_prepared`: Granted by a subclass/oath/domain (always prepared). These do NOT count against the
 *   prepared-spell limit and cannot be unprepared or removed.
 */
export type CharacterSpell = Omit<Tables<"character_spells">, "source_type" | "resets_on" | "casting_ability"> & {
  source_type: InnateSourceType;
  resets_on: InnateResetsOn | null;
  casting_ability?: "int" | "wis" | "cha" | null;
};

export type CharacterSpellEntry = CharacterSpell & {
  spell: Spell;
};

// Convenience helpers
/** "Cantrip", "1st", "3rd", "9th": a slot already labelled "Level", and a card's badge. */
export function spellLevelOrdinal(level: number): string {
  return level === 0 ? "Cantrip" : ordinal(level);
}

/** "Cantrip", "1st-Level", "3rd-Level": the level in running text. */
export function spellLevelLabel(level: number): string {
  return level === 0 ? "Cantrip" : `${spellLevelOrdinal(level)}-Level`;
}

/** A spell's level as a bookmark tab's value (#1179): digits, a cantrip as "C". */
export function spellLevelTab(level: number): string {
  return level === 0 ? "C" : String(level);
}

/** The bookmark tab a spell's level hangs in, tinted by its school (#1179). */
export function spellTabFor(spell: { level: number; school: SpellSchool }): {
  text: string;
  label: string;
  toneClass: string;
} {
  return { text: spellLevelTab(spell.level), label: "Spell level", toneClass: SCHOOL_BG[spell.school] };
}

// ── Default spell slots ───────────────────────────────────────────────────────
// Per-level slot counts indexed by character level (index 0 = level 1).
// Each row: [1st, 2nd, 3rd, 4th, 5th, 6th, 7th, 8th, 9th]

const FULL_CASTER_SLOTS: number[][] = [
  [2,0,0,0,0,0,0,0,0], // 1
  [3,0,0,0,0,0,0,0,0], // 2
  [4,2,0,0,0,0,0,0,0], // 3
  [4,3,0,0,0,0,0,0,0], // 4
  [4,3,2,0,0,0,0,0,0], // 5
  [4,3,3,0,0,0,0,0,0], // 6
  [4,3,3,1,0,0,0,0,0], // 7
  [4,3,3,2,0,0,0,0,0], // 8
  [4,3,3,3,1,0,0,0,0], // 9
  [4,3,3,3,2,0,0,0,0], // 10
  [4,3,3,3,2,1,0,0,0], // 11
  [4,3,3,3,2,1,0,0,0], // 12
  [4,3,3,3,2,1,1,0,0], // 13
  [4,3,3,3,2,1,1,0,0], // 14
  [4,3,3,3,2,1,1,1,0], // 15
  [4,3,3,3,2,1,1,1,0], // 16
  [4,3,3,3,2,1,1,1,1], // 17
  [4,3,3,3,3,1,1,1,1], // 18
  [4,3,3,3,3,2,1,1,1], // 19
  [4,3,3,3,3,2,2,1,1], // 20
];

// Half-casters (Paladin, Ranger). Level 1 = no slots.
const HALF_CASTER_SLOTS: number[][] = [
  [0,0,0,0,0], // 1
  [2,0,0,0,0], // 2
  [3,0,0,0,0], // 3
  [3,0,0,0,0], // 4
  [4,2,0,0,0], // 5
  [4,2,0,0,0], // 6
  [4,3,0,0,0], // 7
  [4,3,0,0,0], // 8
  [4,3,2,0,0], // 9
  [4,3,2,0,0], // 10
  [4,3,3,0,0], // 11
  [4,3,3,0,0], // 12
  [4,3,3,1,0], // 13
  [4,3,3,1,0], // 14
  [4,3,3,2,0], // 15
  [4,3,3,2,0], // 16
  [4,3,3,3,1], // 17
  [4,3,3,3,1], // 18
  [4,3,3,3,2], // 19
  [4,3,3,3,2], // 20
];

// Artificer single-class progression. Its round-up rule affects its contribution
// to multiclass caster level, not the levels at which its own slot tiers unlock.
const ARTIFICER_SLOTS: number[][] = [
  [2,0,0,0,0], // 1
  [2,0,0,0,0], // 2
  [3,0,0,0,0], // 3
  [3,0,0,0,0], // 4
  [4,2,0,0,0], // 5
  [4,2,0,0,0], // 6
  [4,3,0,0,0], // 7
  [4,3,0,0,0], // 8
  [4,3,2,0,0], // 9
  [4,3,2,0,0], // 10
  [4,3,3,0,0], // 11
  [4,3,3,0,0], // 12
  [4,3,3,1,0], // 13
  [4,3,3,1,0], // 14
  [4,3,3,2,0], // 15
  [4,3,3,2,0], // 16
  [4,3,3,3,1], // 17
  [4,3,3,3,1], // 18
  [4,3,3,3,2], // 19
  [4,3,3,3,2], // 20
];

// The third-caster table (Eldritch Knight, Arcane Trickster). A character gets it from a
// subclass's own `spellcasting`, never from a class name; this is the table the
// archetype editor's preset and the class AI start from. Slots start at level 3.
export const THIRD_CASTER_SLOTS: number[][] = [
  [0,0,0,0], // 1
  [0,0,0,0], // 2
  [2,0,0,0], // 3
  [3,0,0,0], // 4
  [3,0,0,0], // 5
  [3,0,0,0], // 6
  [4,2,0,0], // 7
  [4,2,0,0], // 8
  [4,2,0,0], // 9
  [4,3,0,0], // 10
  [4,3,0,0], // 11
  [4,3,0,0], // 12
  [4,3,2,0], // 13
  [4,3,2,0], // 14
  [4,3,2,0], // 15
  [4,3,3,0], // 16
  [4,3,3,0], // 17
  [4,3,3,0], // 18
  [4,3,3,1], // 19
  [4,3,3,1], // 20
];

// Warlock pact magic: [slot level, slot count] per character level.
// All slots are the same level and regain on short rest.
const WARLOCK_PACT_SLOTS: [number, number][] = [
  [1,1],[1,2],[2,2],[2,2],[3,2],[3,2],[4,2],[4,2],[5,2],[5,2],
  [5,3],[5,3],[5,3],[5,3],[5,3],[5,3],[5,4],[5,4],[5,4],[5,4],
];

function slotsFromRow(row: number[]): import("./party.types.ts").SpellSlotEntry[] {
  return row
    .map((max, i) => ({ level: i + 1, max, used: 0, pool: "spellcasting" as const, recovery: "long" as const }))
    .filter((s) => s.max > 0);
}

/** Returns the default spell slots for a given class and level per 5e rules. */
export function getDefaultSpellSlots(
  cls: string | null | undefined,
  level: number,
  ruleset: RulesetKey,
): import("./party.types.ts").SpellSlotEntry[] {
  const l = Math.max(1, Math.min(20, Math.round(level)));
  const idx = l - 1;
  switch (cls) {
    case "Bard":
    case "Cleric":
    case "Druid":
    case "Sorcerer":
    case "Wizard":
      return slotsFromRow(FULL_CASTER_SLOTS[idx]);
    case "Paladin":
    case "Ranger":
      if (ruleset === "2024" && idx === 0) return slotsFromRow([2,0,0,0,0]);
      return slotsFromRow(HALF_CASTER_SLOTS[idx]);
    case "Artificer":
      return slotsFromRow(ARTIFICER_SLOTS[idx]);
    case "Warlock": {
      const [slotLevel, count] = WARLOCK_PACT_SLOTS[idx];
      return count > 0 ? [{ level: slotLevel, max: count, used: 0, pool: "pact", recovery: "short" }] : [];
    }
    default:
      return [];
  }
}

/**
 * How a class contributes to the multiclass caster-level sum (PHB page 164).
 *
 * - `full`       — full caster: +1 caster level per class level (Bard, Cleric, Druid, Sorcerer, Wizard)
 * - `half_down`  — half caster (round down): Paladin, Ranger
 * - `half_up`    — half caster (round up): Artificer
 * - `third`      — third caster: a class whose subclass casts (Eldritch Knight, Arcane Trickster)
 * - `pact`       — warlock pact magic — tracked separately, not part of the sum
 * - `none`       — non-caster
 */
export type CasterCategory = "full" | "half_down" | "half_up" | "third" | "pact" | "none";

/** A class entry as the multiclass sum reads it. `category` overrides the class-name lookup: a subclass caster is "third". */
export interface CasterClassEntry {
  class_name: string;
  levels: number;
  category?: CasterCategory;
}

function categoryOf(entry: CasterClassEntry): CasterCategory {
  return entry.category ?? getCasterCategory(entry.class_name);
}

export function getCasterCategory(cls: string | null | undefined): CasterCategory {
  switch (cls) {
    case "Bard":
    case "Cleric":
    case "Druid":
    case "Sorcerer":
    case "Wizard":
      return "full";
    case "Paladin":
    case "Ranger":
      return "half_down";
    case "Artificer":
      return "half_up";
    case "Warlock":
      return "pact";
    default:
      return "none";
  }
}

/**
 * Multiclass caster level per PHB: full = 1x, half_down = floor(L/2),
 * half_up = ceil(L/2), third = floor(L/3). Pact and non-casters don't count.
 */
export function multiclassCasterLevel(
  classes: CasterClassEntry[],
  ruleset: RulesetKey,
): number {
  let sum = 0;
  for (const c of classes) {
    const cat = categoryOf(c);
    if (cat === "full") sum += c.levels;
    else if (cat === "half_down") {
      // The 2024 multiclass rules changed Paladin/Ranger contributions to round up.
      sum += ruleset === "2024" ? Math.ceil(c.levels / 2) : Math.floor(c.levels / 2);
    }
    else if (cat === "half_up") sum += Math.ceil(c.levels / 2);
    else if (cat === "third") sum += Math.floor(c.levels / 3);
  }
  return Math.min(20, sum);
}

/**
 * Slot layout for a multiclass character. Combines classes into a single set
 * of leveled slots from the full-caster table, plus separate pact slots from
 * the warlock table (if the character has warlock levels).
 *
 * Falls back to `getDefaultSpellSlots(class, level)` for single-class
 * characters so single-class casters keep their class-specific progression
 * (Artificer's round-up half-caster table, etc.).
 */
export function getMulticlassSpellSlots(
  classes: CasterClassEntry[],
  ruleset: RulesetKey,
): import("./party.types.ts").SpellSlotEntry[] {
  if (classes.length === 0) return [];
  if (classes.length === 1) {
    const only = classes[0];
    if (only.category === "third") return slotsFromRow(THIRD_CASTER_SLOTS[Math.max(1, Math.min(20, only.levels)) - 1]);
    return getDefaultSpellSlots(only.class_name, only.levels, ruleset);
  }

  const out: import("./party.types.ts").SpellSlotEntry[] = [];

  const casterLevel = multiclassCasterLevel(classes, ruleset);
  if (casterLevel > 0) {
    out.push(...slotsFromRow(FULL_CASTER_SLOTS[casterLevel - 1]));
  }

  const warlock = classes.find((c) => c.class_name === "Warlock");
  if (warlock) {
    const [slotLevel, count] = WARLOCK_PACT_SLOTS[Math.min(20, warlock.levels) - 1];
    if (count > 0) {
      out.push({ level: slotLevel, max: count, used: 0, pool: "pact", recovery: "short" });
    }
  }

  return out;
}

export const SCHOOL_BG: Record<SpellSchool, string> = {
  abjuration:       "bg-school-abjuration",
  conjuration:      "bg-school-conjuration",
  divination:       "bg-school-divination",
  enchantment:      "bg-school-enchantment",
  evocation:        "bg-school-evocation",
  illusion:         "bg-school-illusion",
  necromancy:       "bg-school-necromancy",
  transmutation:    "bg-school-transmutation",
};

/** Text-colour classes for the same ramp. */
export const SCHOOL_TEXT: Record<SpellSchool, string> = {
  abjuration:       "text-school-abjuration",
  conjuration:      "text-school-conjuration",
  divination:       "text-school-divination",
  enchantment:      "text-school-enchantment",
  evocation:        "text-school-evocation",
  illusion:         "text-school-illusion",
  necromancy:       "text-school-necromancy",
  transmutation:    "text-school-transmutation",
};

/** The slim row a spell picker or lookup needs: enough to list, group and look a
 *  spell up, none of the prose. Library and custom spells share the shape;
 *  `is_shared` says which table it came from (library rows have no campaign). */
export interface SpellIndexEntry {
  id: string;
  name: string;
  level: number;
  school: SpellSchool;
  concentration: boolean;
  source: string | null;
  classes: string[];
  is_shared: boolean;
  campaign_id: string | null;
}
