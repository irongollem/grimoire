import type { SpeciesSpeed } from "./species.types.ts";
import type { Json, Tables } from "./database.generated.ts";
import type { AppliedCondition } from "./condition.types.ts";
import type { LevelChoiceRecord } from "../rules/features/levelUpChoices.ts";
import type { RulesetKey } from "./ruleset.types.ts";
import type { WildshapeState } from "./encounter.types.ts";
import type { Coins } from "../lib/currency/currency.ts";

export type SkillProfLevel = "none" | "proficient" | "expertise";
export type SaveKey = "str" | "dex" | "con" | "int" | "wis" | "cha";

export type SkillProficiencies = {
  acrobatics?: SkillProfLevel;
  animal_handling?: SkillProfLevel;
  arcana?: SkillProfLevel;
  athletics?: SkillProfLevel;
  deception?: SkillProfLevel;
  history?: SkillProfLevel;
  insight?: SkillProfLevel;
  intimidation?: SkillProfLevel;
  investigation?: SkillProfLevel;
  medicine?: SkillProfLevel;
  nature?: SkillProfLevel;
  perception?: SkillProfLevel;
  performance?: SkillProfLevel;
  persuasion?: SkillProfLevel;
  religion?: SkillProfLevel;
  sleight_of_hand?: SkillProfLevel;
  stealth?: SkillProfLevel;
  survival?: SkillProfLevel;
};

export type SkillKey = keyof SkillProficiencies;

export const SKILLS: Array<{ key: keyof SkillProficiencies; label: string; ability: SaveKey }> = [
  { key: "acrobatics", label: "Acrobatics", ability: "dex" },
  { key: "animal_handling", label: "Animal Handling", ability: "wis" },
  { key: "arcana", label: "Arcana", ability: "int" },
  { key: "athletics", label: "Athletics", ability: "str" },
  { key: "deception", label: "Deception", ability: "cha" },
  { key: "history", label: "History", ability: "int" },
  { key: "insight", label: "Insight", ability: "wis" },
  { key: "intimidation", label: "Intimidation", ability: "cha" },
  { key: "investigation", label: "Investigation", ability: "int" },
  { key: "medicine", label: "Medicine", ability: "wis" },
  { key: "nature", label: "Nature", ability: "int" },
  { key: "perception", label: "Perception", ability: "wis" },
  { key: "performance", label: "Performance", ability: "cha" },
  { key: "persuasion", label: "Persuasion", ability: "cha" },
  { key: "religion", label: "Religion", ability: "int" },
  { key: "sleight_of_hand", label: "Sleight of Hand", ability: "dex" },
  { key: "stealth", label: "Stealth", ability: "dex" },
  { key: "survival", label: "Survival", ability: "wis" },
];

export type SpellSlotEntry = {
  level: number; // 1–9
  max: number;
  used: number;
  pool: "spellcasting" | "pact" | "temporary";
  recovery: "short" | "long" | "none";
};

/** One custom rule's current effects on a character, as `public.rule_effects` answers them. */
export type RuleEffectsRow = {
  rule_id: string;
  label: string | null;
  value: number | null;
  effects: unknown;
  /** "dm" for the DM's ruling on this character (an `active_effects` entry), absent for a rule or a spell. */
  source?: "dm" | null;
  /** The DM's reason for a ruling, shown beside it. */
  reason?: string | null;
  /** The member whose next d20 roll uses this up (a ruling that ends at `next_roll`); null for one that stays. */
  once_for?: string | null;
};

/** When a thing that lasts on a character ends of itself: with the caster's concentration, at a rest, or only when somebody ends it. No clock. */
export const ACTIVE_EFFECT_ENDS = ["concentration", "short_rest", "long_rest", "dismissed", "next_roll"] as const;
export type ActiveEffectEnds = (typeof ACTIVE_EFFECT_ENDS)[number];

/**
 * One thing that lasts on a character (`party_members.active_effects`, #911 wave 10): a spell cast on it, or something its DM put there.
 * `effects` is the spell's `while_active` as it was when cast, a snapshot a later edit of the spell does not change; it is served to every roll
 * through `rule_effects`, so read it with `parsePassive`, never by hand. `by_member` is the caster, a character of the same table.
 */
export type ActiveEffect = { id: string; label: string; spell_id: string | null; by_member: string | null; ends: ActiveEffectEnds; effects: unknown;
  /** "dm" for the DM's ruling (advantage or disadvantage they gave this character); absent for a spell. Only the campaign's DM may end one. */
  source?: "dm" | null;
  /** Why the DM gave it, in their words; shown to the player. */
  reason?: string | null;
};

/** What is spent of one feature pool, and how it comes back: all on a short or long rest, `short_rest_regain` of a long-rest pool on a short one. */
export type ResourceUse = { used: number; rest: "short" | "long"; short_rest_regain?: number };

/** What one skill's proficiency was before a level changed it; `null` when the skill had no entry. */
export type LevelSkillChange = {
  from: SkillProfLevel | null;
  to: SkillProfLevel;
};

/**
 * Everything one level-up chose, held so a de-level can take it back exactly
 * (#976). `record` carries the class_choices, feats, swaps and ability increases
 * (the increases are already capped, so reverting subtracts exactly them).
 */
export type LevelChoiceEntry = {
  class_name: string;
  /** The class definition the level was taken in; a de-level finds the class row by it. */
  class_definition_id: string;
  is_new_class: boolean;
  /**
   * The level's whole change to max HP: the roll plus what a CON increase added to every earlier level. Entries written
   * before #1309 hold the roll alone, and a de-level subtracts only what is recorded.
   */
  hp_gained: number;
  /** Name of the subclass taken at this level, so a de-level clears it. */
  subclass?: string;
  /** The subclass variant chosen at this level (an affinity, a domain option), so a de-level clears it. */
  subclass_variant?: string;
  spells_learned?: string[];
  cantrips_learned?: string[];
  /** Tool proficiencies a new class gave, taken back with the class. */
  new_class_profs?: string[];
  /**
   * Saving throw keys ("wis") a character's first class gave at this level, only those it did not already hold; a
   * de-level removes exactly these. A later class gives none.
   */
  saves?: string[];
  /** Tools and languages the level's features gave outright (#994); a de-level removes exactly these. */
  granted_profs?: { tools: string[]; languages: string[] };
  /** Spells the level's features, feats and Eldritch Invocations added to the sheet, taken back with the level. */
  feature_spells?: string[];
  /**
   * What the level chose, exactly enough to take it back. Every level has one:
   * history written before #976 was converted by migration 20261005181020.
   */
  record: LevelChoiceRecord;
  skills: Record<string, LevelSkillChange>;
  /** Item ids added to and removed from `weapon_masteries`. */
  masteries: { added: string[]; removed: string[] };
};

export type LevelChoices = Record<string, LevelChoiceEntry>;

/**
 * A player-defined attack button (#568) — for attacks not derived from
 * equipment: companion attacks, class features, improvised setups.
 * `damage` is a dice expression parseable by `parseExpression` ("2d6+3").
 * `attack_bonus: null` means no to-hit roll (auto-hit / save-based) — only
 * the damage button renders.
 */
export type CustomAttack = {
  id: string;
  name: string;
  attack_bonus: number | null;
  damage: string;
  damage_type: string | null;
};

/**
 * A character's secret Perception d20 waiting to be used (optional rule `awareness_rolls`). DM only.
 *
 * What the columns mean beyond their type:
 * - `d20`: The die waiting to be used; the bonus is added from the character as it stands.
 * - `d20_second`: The second die, read only when the check has disadvantage at the moment it is used.
 */
export type AwarenessRoll = Tables<"awareness_rolls">;

/** A character's species, subrace and background as they grant features: each one's name and its feature ids by level. */
export type OriginGrants = {
  species: {
    name: string;
    features: Record<string, string[]> | null;
    /** What it walks, flies, swims, climbs and burrows, in feet; a subrace's own replaces it mode by mode. */
    speed: SpeciesSpeed | null;
    /** Null for no subrace, or one the species does not list. */
    subrace: { name: string; features: Record<string, string[]> | null; speed: SpeciesSpeed | null } | null;
  } | null;
  background: { name: string; features: Record<string, string[]> | null } | null;
};

/** Columns whose jsonb (or text) shape this file narrows; everything else is read straight from the generated row. */
type PartyMemberNarrowed =
  | "ruleset"
  | "skill_proficiencies"
  | "saving_throw_proficiencies"
  | "conditions"
  | "coins"
  | "spell_slots_used"
  | "temporary_spell_slots"
  | "resources_used"
  | "class_choices"
  | "active_infusions"
  | "custom_attacks"
  | "concentration"
  | "wildshape_state"
  | "portrait_focal_point"
  | "active_effects"
  | "doll"
  | "rest_called";

/**
 * Columns a hand-built `PartyMember` (a test fixture, a draft) may leave out. The database always returns them
 * (`null` or a default), so a row read from it carries every one.
 */
type PartyMemberLoose =
  | "assumed_from_id"
  | "doll_requested_at"
  | "senses"
  | "alignment"
  | "personality_traits"
  | "ideals"
  | "bonds"
  | "flaws"
  | "ai_speaks"
  | "ai_stands_in"
  | "deity"
  | "deity_id"
  | "age"
  | "born_year"
  | "born_month"
  | "born_day"
  | "gender"
  | "pronouns"
  | "height"
  | "physical_description"
  | "player_description"
  | "experience_points"
  | "wildshapes_used";

type PartyMemberRow = Tables<"party_members">;

/**
 * What the columns mean beyond their type:
 * - `assumed_from_id`: The DM-offered character this one was copied from by "Play this character"; null otherwise.
 * - `doll_requested_at`: When the player asked the DM to draw their doll (#975); null = no open ask.
 * - `senses`: Senses beyond the species' own ("darkvision 60 ft., blindsight 10 ft."); the battle map reads the
 *   ranges.
 * - `curses`: curse names, e.g. ["Mummy Rot", "Bestow Curse"]
 * - `portrait_url`: tall profile image.
 * - `ai_speaks`: The player's own word that the AI may speak for this character when someone else plays them (#1021
 *   row 26).
 * - `ai_stands_in`: The Dungeon Master's word that the AI plays this character in chat while its player is away, at
 *   the DM's cost (#1021 row 26). Only the DM may change it.
 * - `born_year`: Birth date on the campaign's calendar (#1086); the year alone gives an age.
 * - `player_description`: Player-authored description visible to the whole party.
 * - `experience_points`: Experience points (optional — campaigns using milestone levelling leave it 0)
 * - `weapon_masteries`: 2024-only: item ids (matching `Item.id`) of weapons this character has mastery with.
 *   Empty/unused under 2014.
 * - `days_without_food`: Days in a row without food on the road; written only where the campaign counts food (rule
 *   `rations`, #1222).
 * - `carry_capacity_override`: expression: "*2", "+30", "-10", or bare number for absolute.
 */
export type PartyMember = Omit<PartyMemberRow, PartyMemberNarrowed | PartyMemberLoose> &
  Partial<Pick<PartyMemberRow, PartyMemberLoose>> & {
    /** This character's own edition; changes only through `convert_party_member_ruleset`. */
    ruleset: RulesetKey;
    /**
     * The character's level: its class rows plus `unspent_levels`. Derived by the database (`public.level`, a computed
     * field), so a query must select it by name (`select("*, level")`); `*` does not include it. Never written.
     * Rules that follow levels the character has spent (proficiency, hit dice, spells) read the class rows instead.
     */
    level: number;
    /**
     * Derived by the database from the levels spent on classes (`public.proficiency_bonus`, a computed field like
     * `level`), so a query must select it by name; `*` does not include it. Never written.
     */
    proficiency_bonus: number;
    /**
     * What the species, subrace and background grant (`public.origin_grants`, a computed field like `level`), so a query must
     * select it by name; `*` does not include it. Never written.
     */
    origin_grants: OriginGrants;
    /**
     * What the custom rules of its table do to the character now (`public.rule_effects`, a computed field like `level`). The effects are
     * a DM's JSON: read them with `parseRuleEffects`. `label` is null for a rule the DM keeps hidden. Never written.
     */
    rule_effects: RuleEffectsRow[];
    /** Generated paper doll (jsonb, shape in @edge-shared/paperDoll/types.ts); never trust it, read with parseDollSheets. */
    doll?: unknown;
    portrait_focal_point?: { x: number; y: number } | null;
    skill_proficiencies: SkillProficiencies;
    saving_throw_proficiencies: SaveKey[];
    conditions: AppliedCondition[];
    /** The purse, in the campaign's own denominations (#934). */
    coins: Coins;
    /**
     * The character's slots: maxima from its class rows, what is spent from the row (`public.spell_slots`, a computed field like
     * `level`), so a query must select it by name; `*` does not include it. Never written: a pip is `set_spell_slot_used`, a cast
     * or a rest its own function.
     */
    spell_slots: SpellSlotEntry[];
    /** What `spell_slots` reads, by "pool:level" and by slot level. Read `spell_slots`. */
    spell_slots_used: Record<string, number>;
    temporary_spell_slots: Record<string, number>;
    /**
     * Feature uses spent, by `FeatureUses.key`; no entry is none spent. Written by `use_resource`, a cast or a rest, never with the
     * row. How the uses come back is recorded when they are spent; the maxima are the pools the held features give (`resourcePools`).
     */
    resources_used: Record<string, ResourceUse>;
    class_choices: Record<string, Json | undefined>;
    active_infusions: { feature_id: string; inv_item_id: string | null }[];
    /** Player-defined attack buttons not derived from equipment (companion attacks, etc. — #568). */
    custom_attacks: CustomAttack[];
    /** What each spent level gave, from its grant (`public.level_choices`, a computed field like `level`). Never written: a level-up records it. */
    level_choices: LevelChoices;
    /** Levels the character holds and has not spent (`public.unspent_levels`, a computed field like `level`). Never written: the DM grants them. */
    unspent_levels: number;
    /**
     * What lasts on the character now (a spell cast on it). The database serves it to every roll through `rule_effects`; this list is for showing
     * it and ending it (`end_active_effect`). Never written with the row: `put_spell_effect` puts one on. Absent on a hand-built row or a read
     * cached before the column existed: use `activeEffectsOf`.
     */
    active_effects?: ActiveEffect[];
    concentration?: ConcentrationState | null;
    wildshape_state?: WildshapeState | null;
    /** The rest the DM called that this character has not taken yet (#1437 t6); `take_spellcasting_rest` clears it. A notice, never a gate. */
    rest_called?: "short" | "long" | null;
  };

export type ConcentrationState = {
  spellId: string | null;
  spellName: string;
  castAtLevel: number;
  startedRound: number | null;
  appliedEffectIds: string[];
  /** When this cast began: casting the same spell again is a new cast, which ends what the last one held on others. Absent on a cast from before #911 wave 10. */
  castAt?: string;
};

/**
 * `level` is derived (the class rows plus the levels held unspent), so it is never written; a character's classes are its
 * `character_classes` rows and its levels its `level_grants` (the database gives a new character its first).
 */
export type PartyMemberInsert = Omit<PartyMember, "id" | "user_id" | "owner_user_id" | "is_dm_managed" | "assumed_from_id" | "created_at" | "updated_at" | "level_choices" | "ruleset" | "level" | "proficiency_bonus" | "origin_grants" | "spell_slots" | "spell_slots_used" | "temporary_spell_slots" | "resources_used" | "rule_effects" | "active_effects" | "unspent_levels" | "days_without_food" | "doll"> & {
  owner_user_id?: string | null;
  /** The column's default (0) for a new character: nobody starts out hungry. */
  days_without_food?: number;
  ruleset: RulesetKey;
};
/**
 * `ruleset` is not client-writable: it changes only through `convert_party_member_ruleset`.
 *
 * What the columns mean beyond their type:
 * - `ac`: The retired stored AC can only be cleared (the one-time notice's "Got it"), never set.
 */
export type PartyMemberUpdate = Partial<Omit<PartyMemberInsert, "ruleset">>;

// ── Armour Class ─────────────────────────────────────────────────────────────
// Armour Class is calculated from the character, their gear, the features they hold and their conditions
// (`@/rules/armorClass`), never stored. Unarmored Defense, Draconic Resilience, a species' natural armour and the
// Mage Armor spell are effects of those features and conditions; the highest calculation they qualify for wins.

// ── XP-per-level table (D&D 5e PHB) ──────────────────────────────────────────
// Total XP required to reach each level. Index 0 → Lv 1, index 19 → Lv 20.
// At level N, you need LEVEL_XP_THRESHOLDS[N-1] total XP; the next level
// unlocks at LEVEL_XP_THRESHOLDS[N].
export const LEVEL_XP_THRESHOLDS: number[] = [
  0,        // 1
  300,      // 2
  900,      // 3
  2_700,    // 4
  6_500,    // 5
  14_000,   // 6
  23_000,   // 7
  34_000,   // 8
  48_000,   // 9
  64_000,   // 10
  85_000,   // 11
  100_000,  // 12
  120_000,  // 13
  140_000,  // 14
  165_000,  // 15
  195_000,  // 16
  225_000,  // 17
  265_000,  // 18
  305_000,  // 19
  355_000,  // 20
];

/** Highest level whose XP requirement <= the given total. */
export function levelForXp(xp: number): number {
  let lvl = 1;
  for (let i = 0; i < LEVEL_XP_THRESHOLDS.length; i++) {
    if (xp >= LEVEL_XP_THRESHOLDS[i]) lvl = i + 1;
    else break;
  }
  return lvl;
}

/** XP required to reach the next level after the given total level. Null at 20. */
export function xpForNextLevel(currentLevel: number): number | null {
  if (currentLevel >= 20) return null;
  return LEVEL_XP_THRESHOLDS[currentLevel] ?? null;
}

/** Total XP required to reach `level` (the floor of that level's bracket). */
export function xpForLevel(level: number): number {
  const idx = Math.max(1, Math.min(20, level)) - 1;
  return LEVEL_XP_THRESHOLDS[idx];
}
