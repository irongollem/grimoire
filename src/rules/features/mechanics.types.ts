import type { AbilityKey } from "../characterCreation.ts";
import type { SkillKey } from "../../types/party.types.ts";
import type { SpellSchool } from "../../types/spellSchools.ts";
import type { PassiveEffect } from "../../systems/dnd5e/engine/effects.types.ts";

/**
 * What a feature does, as data (#976). One shape serves an official feature,
 * whose mechanics the admin import writes from the SRD catalogues, and a
 * homebrew one, which a DM edits through the same fields. Text never lives
 * here: the rules wording is the row's `description`, and this says only what
 * the sheet, the roller and level-up need in order to act on it.
 *
 * Every level in this file is a level **in the class that grants the feature**,
 * not the character's total level, because that is how every class table in
 * both editions is written. A feat has no granting class, so its levels are
 * the character's total level.
 *
 * Anything absent means "this feature does not do that": no activation is a
 * passive feature, no `uses` is unlimited, no `choices` asks nothing.
 */

/** How using the feature is spent. Absent on `FeatureMechanics` means passive. */
export const ACTIVATIONS = ["action", "bonus_action", "reaction", "special"] as const;
export type Activation = (typeof ACTIVATIONS)[number];

export const RECHARGES = ["short", "long", "turn", "dawn"] as const;
/** When spent uses come back. A long rest also restores everything that recharges on a short one. */
export type Recharge = (typeof RECHARGES)[number];

/**
 * A value that changes with level, as the class table prints it. Only the
 * levels where the value changes are listed; a level reads the nearest listed
 * level at or below it, and a level below the first listed one has no value.
 */
export type ByLevel<T> = Record<string, T>;

/** How many uses (or points, for a pool) the feature has at a level. */
export type UsesAmount =
  | { kind: "fixed"; value: number }
  | { kind: "by_level"; values: ByLevel<number> }
  | { kind: "proficiency" }
  /**
   * The ability's modifier plus `bonus`, never below `min` (Bardic Inspiration:
   * Charisma, minimum 1; 2014 Divine Sense: 1 + Charisma, bonus 1).
   */
  | { kind: "ability_mod"; ability: AbilityKey; min: number; bonus?: number }
  /** Level in the granting class times `multiplier` (Lay on Hands 5, 2014 Ki 1). */
  | { kind: "class_level"; multiplier: number }
  /** Unlimited from this level on (2014 Barbarian Rage at 20). Combined with another amount below it. */
  | { kind: "unlimited_from"; level: number; below: Exclude<UsesAmount, { kind: "unlimited_from" }> };

export type FeatureUses = {
  /**
   * The key the character's `resources_used` entry is stored under. Stable
   * across editions for the same idea (`rage`, `channel_divinity`, `ki`), so a
   * converted character keeps its spent count. Unique within one character.
   */
  key: string;
  /** What the pips are called on the sheet ("Rage", "Focus Points", "Lay on Hands"). */
  label: string;
  amount: UsesAmount;
  recharge: Recharge;
  /** A later level changes the recharge (2014 Bard, Font of Inspiration at 5: long becomes short). */
  recharge_from?: { level: number; recharge: Recharge };
  /**
   * How many spent uses a short rest gives back when `recharge` is `long`
   * (2024 Rage and Channel Divinity regain one). Absent means none.
   */
  short_rest_regain?: number;
  /** Spent in chosen amounts rather than one at a time (Lay on Hands, Ki/Focus, Sorcery Points). */
  pool: boolean;
  /**
   * The id of a spell the feature lets the character cast once per use without a slot (2024 Paladin's Smite: Divine Smite). A creature the app
   * plays casts it first while a use is left.
   */
  free_spell?: string;
};

/**
 * The reserved pool key for a druid's Wild Shape uses. It is not a feature
 * pool: the count lives in `party_members.wildshapes_used` (spent, not
 * remaining) with its maximum from `wildShapeRules`, and a rest resets it the
 * way it always has. A cost naming it ("Expend a use of your Wild Shape"
 * on a circle feature) spends one of those uses; a character with no Wild
 * Shape (not a druid, or below druid level 2) has no such pool, so the thing
 * is unusable, never free. No `FeatureUses.key` may take it.
 */
export const WILD_SHAPE_KEY = "wild_shape";

/**
 * Uses spent from a pool, named by its `FeatureUses.key`. The pool may be this
 * feature's own or another's: Cutting Words spends Bardic Inspiration, Stunning
 * Strike spends Ki, Preserve Life spends Channel Divinity. A key the character
 * has no pool for makes the thing unusable, never free. `wild_shape` is the one
 * reserved key (see `WILD_SHAPE_KEY`).
 */
export type UsesCost = {
  key: string;
  amount: number;
};

/** A labelled value from the class table (Sneak Attack "3d6", Rage Damage "+2", Martial Arts "d8"). */
export type FeatureScaling = {
  label: string;
  values: ByLevel<string>;
  /** What the value is for, where the app acts on it: the die a creature's bare hands deal (Martial Arts). Absent: shown only. */
  use?: "unarmed_die";
};

/** What a damage rider may be added to. */
export const RIDER_TARGETS = [
  "weapon",
  "melee_weapon",
  /** A melee weapon attack using Strength (Rage damage). */
  "melee_strength",
  /** A finesse or ranged weapon attack (Sneak Attack). */
  "finesse_or_ranged",
  /** A melee weapon wielded in one hand with no other weapon held; a shield is fine (Dueling). */
  "one_handed_alone",
  /** A melee weapon with the two-handed or versatile property, wielded with two hands (Great Weapon Fighting). */
  "melee_two_hands",
  "unarmed",
  /** Any spell's attack or damage roll. */
  "spell",
  /** A cantrip's attack or damage roll, never a levelled spell's (Potent Spellcasting, Blessed Strikes). */
  "cantrip",
] as const;
export type RiderTarget = (typeof RIDER_TARGETS)[number];

export type RiderDice =
  /** The feature's own `scaling` value at the current level. */
  | { kind: "scaling" }
  /**
   * A flat amount worked out from the character when the damage is rolled
   * ("+ your Charisma modifier (minimum +1)", Aura of Loathing). It is a
   * modifier, never rolled and never doubled on a critical hit. `min` floors
   * the sum.
   */
  | { kind: "flat"; add: EffectAdd[]; min?: number }
  | { kind: "fixed"; expression: string }
  /**
   * Grows with the spell slot spent: `base` at the slot level `base_level`,
   * plus `per_level` for each level above, up to `max` dice in total
   * (2014 Divine Smite: 2d8 at 1st, +1d8 per level, at most 5d8).
   */
  | { kind: "slot"; base: string; base_level: number; per_level: string; max_dice: number };

/**
 * Extra damage the player may add to a damage roll. Every rider is a checkbox
 * the player ticks, never applied by itself, so a rider whose condition the app
 * cannot see (Colossus Slayer's wounded target, Divine Smite's extra die against
 * a fiend) is still a rider: the player knows the target, the app does not.
 * A flat value from `scaling` ("+2") is added as a modifier, not rolled.
 */
export type DamageRider = {
  /** Shown on the damage roll's checkbox ("Sneak Attack", "Rage"). */
  label: string;
  dice: RiderDice;
  /** Absent means the weapon's own damage type. */
  damage_type?: string;
  applies_to: RiderTarget;
  once_per_turn: boolean;
  /**
   * Only offered while this toggle is on (Rage damage needs Rage). The key of a
   * `FeatureToggle`, this feature's or another's: a Path of Hellfire rider names
   * the barbarian's `rage`. A key the character has no toggle for is never on.
   */
  requires_toggle?: string;
  /** What adding it spends. Absent means free. */
  cost?:
    | ({ kind: "uses" } & UsesCost)
    /** `spell` is the id of the spell the slot casts (2024's Divine Smite): a feature's free cast of that spell (`FeatureUses.free_spell`) pays for it, and of no other. Absent: no spell, only a slot pays. */
    | { kind: "spell_slot"; spell?: string };
  /**
   * What a creature the app plays for the character (an ally in a fight) must see before it adds the rider. The one condition the app can
   * check is Sneak Attack's: advantage on the roll, or another enemy of the target within 5 feet of it. Absent: the rider needs nothing.
   */
  needs?: "advantage_or_adjacent_ally";
  /**
   * Applies by itself whenever what the rider states holds (`applies_to`, `requires_toggle`, `needs`, `against`, `once_per_turn`). Only a rider with `auto`
   * is added by a creature the app plays; one without a condition the data states in full (Colossus Slayer's wounded target) is left to the browser's picker.
   * A rider with a `cost` is a choice the ally makes, and one that rides `with` another follows it: neither needs it.
   */
  auto?: true;
  /** Only against a creature of one of these types ("fiend", "undead"), for a rider the app adds by itself. Absent: any creature. */
  against?: string[];
  /** The `label` of the rider on this feature that this one rides with: added only where that one is (Divine Smite's extra die). */
  with?: string;
};

/**
 * A rule about the weapon's damage dice themselves (Great Weapon Fighting): which attacks it covers (`applies_to`, the
 * same targets a rider has), whose dice (`which`: the weapon's own, or every damage die of the roll), and what it does to
 * a die: `reroll_up_to` rolls a die again once when it lands at or below that number and keeps the new face (2014),
 * `treat_below_as` counts a lower face as that number (2024). Either or both may be given.
 */
export type WeaponDiceRule = {
  applies_to: RiderTarget;
  which: "weapon" | "all";
  reroll_up_to?: number;
  treat_below_as?: number;
};

/** A state the player switches on and that ends by itself (Rage). */
export type FeatureToggle = {
  key: string;
  label: string;
  /** What switching it on spends. */
  spends?: UsesCost;
  /** When it ends by itself, besides being switched off. */
  ends_on: "short_rest" | "long_rest";
  /** The condition switching it on puts on the creature in a fight (Rage: "Raging"). Absent: none. */
  condition?: string;
};

export const EFFECT_KINDS = ["attack", "save", "heal", "temp_hp", "damage", "extra_action", "unarmed_strikes"] as const;
/**
 * What an effect is: an attack roll, a saving throw it forces, healing, temporary hit points (rolled like healing, but they
 * are not healing), plain damage, or one of two that roll nothing: `extra_action` (one more action this turn, Action Surge) and
 * `unarmed_strikes` (`count` unarmed strikes, Flurry of Blows).
 */
export type EffectKind = (typeof EFFECT_KINDS)[number];

/** What a damage or healing total gets added to its dice, read from the character at roll time. */
export type EffectAdd =
  | { kind: "ability"; ability: AbilityKey }
  | { kind: "proficiency" }
  /** Level in the granting class. */
  | { kind: "class_level" };

/** The ability this character raised when it took this feat (Telekinetic: "the score increased by this feat"). */
export const FEAT_ABILITY = "feat_ability_increase" as const;

/** What an effect's attack bonus or save DC reads: an ability, the granting class's spellcasting, or (a feat only) the ability the feat raised. */
export type EffectSource = AbilityKey | "spell" | typeof FEAT_ABILITY;

/**
 * A roll the feature (or one of its sub-actions) makes. Numbers come from the
 * character at roll time, never from the row: the row says "Constitution save,
 * DC from Charisma, 1d6 thunder, 2d6 from 10th level" and the sheet works out
 * the DC and the dice for this character.
 */
export type FeatureEffect = {
  kind: EffectKind;
  /** kind "attack": to-hit = proficiency + the ability's modifier, or the granting class's spell attack. */
  attack?: { delivery: "melee" | "ranged"; ability: EffectSource; range?: string };
  /** kind "save" (or an attack whose hit forces one): DC = 8 + proficiency + modifier of dc_ability, or the granting class's spell save DC. */
  save?: { ability: AbilityKey; dc_ability: EffectSource; success: "half" | "none" };
  /** Damage (or healing, or temporary hit point) dice by level in the granting class: { "3": "1d6", "10": "2d6" }. A flat value ("5") is allowed. Absent for a save that only imposes something, and for a flat amount, which is all `add` ("fire damage equal to your proficiency bonus"). */
  dice?: ByLevel<string>;
  /** One of `DAMAGE_TYPES`; absent for healing and for typeless damage. */
  damage_type?: string;
  /** Added to the damage, healing or temporary hit point total. */
  add?: EffectAdd[];
  /** The sum of `add` is never below this ("Charisma modifier (minimum of 1)"); the dice are not floored. */
  min?: number;
  /** Shown beside the roll: "15-ft cone", "30 ft". */
  area?: string;
  /** kind "unarmed_strikes": how many strikes, by level in the granting class ({ "2": 2 }). */
  count?: ByLevel<number>;
};

/** A named thing the feature lets you do, listed under its activation (Cunning Action's Dash). */
export type SubAction = {
  name: string;
  activation: Activation;
  /** What doing it spends. Absent means free: a sub-action never inherits the feature's own use, since it is often a follow-up. */
  spends?: UsesCost;
  /** What rolling it does (Eldritch Cannon: Flamethrower). */
  effect?: FeatureEffect;
};

/** The 2024 feat categories. 2014 feats have none. */
export const FEAT_CATEGORIES = ["origin", "general", "fighting_style", "epic_boon"] as const;
export type FeatCategory = (typeof FEAT_CATEGORIES)[number];

/** The fixed option lists a choice can draw from. Each has its data in `src/data` or the database. */
export const OPTION_SETS = [
  "fighting_style",
  "eldritch_invocation",
  "maneuver",
  "metamagic",
  "pact_boon",
  "favored_enemy",
  "favored_terrain",
  "weapon_mastery",
  "wild_shape_form",
  "artificer_infusion",
] as const;
export type OptionSet = (typeof OPTION_SETS)[number];

/** What a choice picks. */
export type ChoicePick =
  /** A feat of these categories (2024), or any feat when `categories` is null (2014). */
  | { kind: "feat"; categories: FeatCategory[] | null }
  /** 2014 Ability Score Improvement: +2 to one ability, +1 to two, or a feat when the table allows feats. */
  | { kind: "asi_or_feat" }
  /** Skills you are already proficient in, which become expertise. Also takes Thieves' Tools where the book says so. */
  | { kind: "expertise"; thieves_tools: boolean }
  /** New skill proficiencies, from a list or (`from` empty) any skill. */
  | { kind: "skill"; from: SkillKey[] }
  | { kind: "option"; set: OptionSet }
  /** A homebrew list of names (a homebrew college's wing). */
  | { kind: "custom"; options: string[] }
  /**
   * Spells of one level learned from a class's spell list (0 = cantrips).
   * `lists` names the spell lists by class name ("Wizard"). With more than one,
   * the list is the one the granting feat's variant names ("Magic Initiate (Wizard)"),
   * and the union of them all when there is no variant to say.
   * A class feature's picks become spells of the granting class, always prepared
   * (Arcane Initiate: wizard cantrips that count as cleric cantrips); a feat's picks
   * are spells of the feat. `free_cast`: a levelled pick may be cast once per long
   * rest without a slot (Magic Initiate). An empty `lists` means any class's list
   * (Fey Touched: "a 1st-level spell of the divination or enchantment school").
   * `schools`, when given, keeps only spells of those schools (lower-case, as
   * `library_spells.school` stores them); absent means every school.
   */
  | {
      kind: "spell";
      lists: string[];
      level: number;
      free_cast: boolean;
      schools?: SpellSchool[];
      /** The ability a picked spell is cast with; `feat_ability_increase` is the one the character raised with this feat (Fey Touched). Absent: the default. */
      casting_ability?: "int" | "wis" | "cha" | typeof FEAT_ABILITY;
    };

export type ChoiceCount =
  /** Every level that grants this feature asks for `amount` more (ASI at 4, 8, 12; Expertise at 1 and 6). */
  | { kind: "per_grant"; amount: number }
  /** The total known at a level; level-up asks for the difference (Eldritch Invocations, Metamagic, Weapon Mastery). */
  | { kind: "known"; values: ByLevel<number> };

export type FeatureChoice = {
  /**
   * Where the picks are stored on the character, `class_choices[key]`. Stable
   * for the same idea across editions (`eldritch_invocations`, `fighting_style`).
   */
  key: string;
  /** The picker's heading at level-up ("Eldritch Invocations"). */
  label: string;
  pick: ChoicePick;
  count: ChoiceCount;
  /** At a level that grants this choice, one earlier pick may be swapped for another (invocations, maneuvers, 2024 Weapon Mastery). */
  replace_on_level_up: boolean;
};

/** A spell a feature grants outright, rather than asking the player to choose from a list. */
export type FeatureSpellGrant = {
  spell_id: string;
  /**
   * The level from which the grant holds: the granting class's level for a class feature, the character's for anything else
   * (`private.owed_feature_spells`). Absent: from when the feature is held. Not read for a feat, whose spells are written once,
   * when it is taken.
   */
  level?: number;
  /** For feats such as Telekinetic, use the ability the character chose to increase for this feat. */
  casting_ability?: "int" | "wis" | "cha" | typeof FEAT_ABILITY;
  /** A limited free cast tracked on the character's innate spell list. */
  free_cast?: { uses: number; resets_on: "short_rest" | "long_rest" };
};

export type FeatureGrants = {
  /** Proficiencies the feature gives outright, with no choice (2014 Arcana Domain's Arcane Initiate: Arcana). */
  skills?: SkillKey[];
  /** Tool names as the sheet stores them in `tool_proficiencies`. */
  tools?: string[];
  /** Language names as the sheet stores them in `languages`. */
  languages?: string[];
  /** Fixed spell ids granted when this feature or feat is gained. */
  spells?: FeatureSpellGrant[];
};

export type FeatureMechanics = {
  activation?: Activation;
  /** What using the feature itself spends (Cutting Words: one Bardic Inspiration). Absent on a feature with its own non-pool uses and no sub-actions means one of those uses. */
  spends?: UsesCost;
  uses?: FeatureUses;
  scaling?: FeatureScaling;
  riders?: DamageRider[];
  /** What the feature does to the weapon's own damage dice (Great Weapon Fighting's rerolls). */
  weapon_dice?: WeaponDiceRule[];
  toggle?: FeatureToggle;
  actions?: SubAction[];
  /** What using the feature itself rolls (a thunder save forced on an attacker). Sub-actions carry their own. */
  effect?: FeatureEffect;
  choices?: FeatureChoice[];
  grants?: FeatureGrants;
  /** What the feature does to a number by simply being held: advantage, a bonus, an AC formula, a sense, a resistance (#911). Applied by the engine (`systems/dnd5e/engine`). */
  passive?: PassiveEffect[];
  /**
   * An optional feature that may be taken instead of another of the same
   * class (an alternative class feature), named by that feature's `conceptual_key`. Offered
   * only when the table enables `alternative_class_features`.
   */
  replaces?: string;
  /** The class whose feature `replaces` names: the same key exists on several classes (`fighting-style`). Set together with `replaces`. */
  replaces_class?: string;
  /** This row is one option of a fixed option set (an Artificer infusion), offered from this level of the class that asks. */
  option_of?: { set: OptionSet; min_level: number };
};

/**
 * The kinds of row in `class_features`. A feature a class grants and a feat a character chooses are offered where
 * features are picked; a species' trait and a background's feature are dedicated to what grants them (#911 wave 3,
 * #1292 PR 7): the kind is the marker, so the free pickers (`useAllFeatures`, the feat picker) never offer them, and
 * in every other way they are one more feature carrying rules.
 */
export const FEATURE_KINDS = ["feature", "feat", "species_trait", "background_feature"] as const;
export type FeatureKind = (typeof FEATURE_KINDS)[number];

/** A prerequisite a character must meet to take a feat. Every listed condition must hold. */
export type FeatPrerequisites = {
  /** Character level at least this. */
  level?: number;
  /** At least one of these abilities at or above its score (2014 Grappler: Str 13; 2024 lists "Str or Dex 13"). */
  abilities?: { any_of: Partial<Record<AbilityKey, number>> };
  /** Can cast at least one spell (or, for 2014, has the Spellcasting or Pact Magic feature). */
  spellcasting?: boolean;
  /** Proficiency with this armour category. */
  armor?: "light" | "medium" | "heavy" | "shield";
  /** The character has the Fighting Style feature (2024 Fighting Style feats). */
  fighting_style_feature?: boolean;
};

/** The ability increase a feat grants: `amount` to one of `abilities` (or split as the ASI allows). */
export type FeatAbilityIncrease = {
  abilities: AbilityKey[];
  amount: number;
  /** The ASI: +2 to one, or +1 to two. */
  split: boolean;
  /** Not above this score (20 normally; 30 for an Epic Boon). */
  max: number;
};
