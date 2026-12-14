/**
 * The vocabulary of the rule engine (#911): what a rule can do to a number, in data.
 *
 * A rule is data on the thing that imposes it (a feature row's `mechanics.passive`, a condition, later an item, a
 * custom rule or an encounter event), in these shapes; it reaches a number only through the resolvers in
 * `resolve.ts`. The shapes are plain JSON so they live in jsonb and are authored in a form. They follow the
 * architecture sketch recorded on #911; the few additions the sketch did not name are marked "Added".
 *
 * Edge-importable: type imports only, all relative.
 */
import type { ByLevel } from "../../../rules/features/mechanics.types.ts";
import type { SkillKey } from "../../../types/party.types.ts";
import type { DefenseBypass } from "../../../types/statBlock.types.ts";

/** The six abilities (the same union as `AbilityKey` in rules/characterCreation.ts). */
export type AbilityKey = "str" | "dex" | "con" | "int" | "wis" | "cha";

/** A number a rule adds. A list of amounts is summed. */
export type Amount =
  | { kind: "flat"; value: number }
  | { kind: "ability"; ability: AbilityKey }
  /** Proficiency bonus times the multiplier (Jack of All Trades: 0.5, rounded down). */
  | { kind: "proficiency"; multiplier?: 0.5 | 1 | 2 }
  /** `per` (default 1) for each level: of the class that grants the effect, or of the character. */
  | { kind: "level"; of: "class" | "character"; per?: number }
  /** The value at the nearest listed level at or below the granting class level. */
  | { kind: "by_level"; values: ByLevel<number> }
  /** A custom rule's current value. */
  | { kind: "tracker" };

/**
 * Which d20 Tests an effect covers. A part left out means any. Added: `{ roll: "any" }`, every d20 Test (2024
 * Exhaustion); `within_five_feet` on an attack (Prone: advantage from within 5 ft, disadvantage from farther).
 */
/** What an attack is made with: a weapon, bare hands or a spell. */
export const ATTACK_WITHS = ["weapon", "unarmed", "spell"] as const;
export type AttackWith = (typeof ATTACK_WITHS)[number];

export type D20Test =
  | { roll: "any" }
  | { roll: "attack"; delivery?: "melee" | "ranged"; with?: "weapon" | "spell" | "unarmed"; /** What the weapon is, not how the attack is delivered: a thrown dagger is a melee weapon delivered at range, a dart a ranged weapon (Archery). */ weapon?: "melee" | "ranged"; within_five_feet?: boolean }
  | { roll: "check"; abilities?: AbilityKey[]; skills?: SkillKey[]; unproficient_only?: boolean; /** Only an ability check made with a skill (SRD 5.2 Jack of All Trades): a plain ability check and initiative do not match. */ skill_only?: true }
  /** `against`: what the save resists ("frightened", "poison", "magic"). */
  | { roll: "save"; abilities?: AbilityKey[]; against?: string[] }
  | { roll: "initiative" }
  | { roll: "death_save" }
  | { roll: "concentration" };

/**
 * The d20 Test being rolled, which a resolver is asked about. Added: the sketch gives only the filter (`D20Test`);
 * this is the roll it is matched against. An initiative roll also counts as an unproficient Dex check (never a check
 * made with a skill), a concentration roll as a Con save and a death save as a save. A part left out is not stated:
 * `matchesD20` does not match a filter on it, and `resolveD20` offers the effect instead (`D20Result.offers`).
 */
export type D20Roll =
  | { roll: "attack"; delivery?: "melee" | "ranged"; with?: "weapon" | "spell" | "unarmed"; /** What the weapon is, not how the attack is delivered: a thrown dagger is a melee weapon delivered at range, a dart a ranged weapon (Archery). */ weapon?: "melee" | "ranged"; within_five_feet?: boolean }
  | { roll: "check"; ability?: AbilityKey; skill?: SkillKey; /** Absent means not known. */ proficient?: boolean }
  | { roll: "save"; ability?: AbilityKey; against?: string[] }
  | { roll: "initiative" }
  | { roll: "death_save" }
  | { roll: "concentration" };

/**
 * The body armour a `when` can ask about: a kind, "not_heavy" (none, light or medium), "light_or_none" (none or light: "you cannot
 * fly while wearing medium or heavy armor"), or "any" (some body armour is worn: Defense).
 */
export const WHEN_ARMORS = ["none", "light", "medium", "heavy", "not_heavy", "light_or_none", "any"] as const;
export type WhenArmor = (typeof WHEN_ARMORS)[number];

/**
 * The conditions under which an effect holds. Every part given must hold. A type alias rather than an interface: it is
 * stored inside `class_features.mechanics` (jsonb), and only an alias is assignable to the generated `Json` type.
 */
export type When = {
  armor?: WhenArmor;
  /** Whether a shield is carried. */
  shield?: boolean;
  /** A toggle of the granting feature that is switched on. */
  toggle?: string;
  /** A condition on the bearer. */
  condition?: string;
  /** The granting item is equipped / attuned. */
  equipped?: boolean;
  attuned?: boolean;
  /** The bearer's Strength score is below this (heavy armour that asks for more than the wearer has). */
  strength_below?: number;
  /** The edition the effect belongs to, for a rule that differs between 2014 and 2024. */
  ruleset?: "2014" | "2024";
};

export const MOVEMENTS = ["walk", "fly", "swim", "climb", "burrow"] as const;
export type Movement = (typeof MOVEMENTS)[number];
export const SPEED_OPS = ["add", "multiply", "cap", "as_walk"] as const;
export type SpeedOp = (typeof SPEED_OPS)[number];
export const SENSES = ["darkvision", "blindsight", "tremorsense", "truesight", "devils_sight"] as const;
export type SenseKind = (typeof SENSES)[number];
export const DEFENSE_LEVELS = ["resistance", "immunity", "vulnerability"] as const;
export type DefenseLevel = (typeof DEFENSE_LEVELS)[number];
/** The word a `defense` uses for every damage type at once ("resistance to all damage"); `except` then names the types it leaves out. */
export const ALL_DAMAGE = "all";
export const PROMPT_TRIGGERS = ["turn_start", "turn_end", "short_rest", "long_rest"] as const;
export type PromptTrigger = (typeof PROMPT_TRIGGERS)[number];
/**
 * What a feature, spell or item can switch on for its bearer where no resource pool says it already (#911 wave 9). A rule
 * whose feature holds a pool (`mechanics.uses.key`: sorcery_points, ki_points, infusion_slots, superiority_dice) is gated by
 * holding that pool, so it needs no unlock.
 */
export const UNLOCK_SYSTEMS = [
  "wild_shape",
  "disguise",
  "pact_weapon",
  "spellbook",
  /** Casting spells at all (Spellcasting, Pact Magic): what links a feature to the spells page. */
  "spellcasting",
  /** Circle of the Moon: the Circle Forms CR, temporary hit points and AC floor. */
  "circle_forms",
  /** 2014 Circle of the Moon: Wild Shape as a bonus action, and spell slots spent to heal. */
  "combat_wild_shape",
  /** 2014 Circle of the Moon: Elemental Wild Shape. */
  "elemental_wild_shape",
] as const;
export type Unlock = (typeof UNLOCK_SYSTEMS)[number];
/** What an `armor_restriction` can forbid the bearer to count: a kind of body armour, or a shield. */
export const RESTRICTED_GEAR = ["light", "medium", "heavy", "shield"] as const;
export type RestrictedGear = (typeof RESTRICTED_GEAR)[number];
export const ROLL_KINDS = ["any", "attack", "check", "save", "initiative", "death_save", "concentration"] as const;

/** Whose roll an effect is about: the bearer's own (`by`), or a roll made against the bearer (`against`). */
export type Side = "by" | "against";

export const ABILITY_SCORE_OPS = ["at_least", "add"] as const;
export type AbilityScoreOp = (typeof ABILITY_SCORE_OPS)[number];

export type PassiveEffect = { when?: When; side?: Side } & (
  | { kind: "d20_mode"; test: D20Test; mode: "advantage" | "disadvantage" }
  | { kind: "d20_bonus"; test: D20Test; add: Amount[]; /** Dice added to the roll (Bless: 1d4). */ dice?: string }
  /** A natural roll below `min_die` counts as `min_die` (Reliable Talent: 10). */
  | { kind: "d20_floor"; test: D20Test; min_die: number }
  /** A way to work out AC: `base` plus the amounts. Usable with a shield only where `allows_shield`. */
  | { kind: "ac_base"; label: string; base: number; add: Amount[]; allows_shield: boolean }
  | { kind: "ac_bonus"; add: Amount[] }
  | { kind: "ac_floor"; value: number }
  /**
   * Gear of a forbidden kind does not count for the bearer (Shellfolk Carapace: no armour): a base from forbidden body armour is not
   * a candidate, a forbidden shield adds nothing, and a creature whose body armour is forbidden counts as wearing none for every `when`.
   */
  | { kind: "armor_restriction"; forbids: RestrictedGear[] }
  /** `mode` is the movement it is about, or all of them. `value` is summed; `as_walk` takes none. */
  | { kind: "speed"; mode: Movement | "all"; op: SpeedOp; value: Amount[] }
  /** Added: armour never slows the bearer (2014 Dwarf): a negative speed `add` from an item that asks for Strength does not count. */
  | { kind: "armor_speed_exempt" }
  /** Counts as this many size categories larger for carrying (Powerful Build: 1). */
  | { kind: "size"; purpose: "carry"; steps: number }
  | { kind: "sense"; sense: SenseKind; feet: number }
  /**
   * `damage_types` are damage types, or `["all"]` for every one except those in `except` (Petrified: resistance to all damage;
   * Rage-like "all damage except psychic"). `unless`: the defense does not count against damage with that property
   * ("nonmagical attacks" is `unless: ["magical"]`, as a stat block's printed defenses say it).
   */
  | { kind: "defense"; level: DefenseLevel; damage_types: string[]; unless?: DefenseBypass[]; except?: string[] }
  /** SRD condition names ("Poisoned"): the bearer cannot be given them by a save-imposed effect. */
  | { kind: "condition_immunity"; conditions: string[] }
  | { kind: "hp_max"; add: Amount[] }
  /**
   * An ability score while the source holds. `at_least`: the score is `value` unless already higher (Amulet of Health: Constitution 19).
   * `add`: the score rises by `value`, never above `max` when given (and never lowered by it); `max` is not allowed on `at_least`.
   */
  | { kind: "ability_score"; ability: AbilityKey; op: AbilityScoreOp; value: number; max?: number }
  /** Added: the hit point maximum, after every `hp_max` add, is multiplied by `factor` (2014 Exhaustion 4: 0.5), rounded down. Factors multiply. */
  | { kind: "hp_max_multiply"; factor: number }
  /** The count at the nearest level at or below the granting class level; `only` limits it to one kind of attack. */
  | { kind: "attacks_per_action"; count: ByLevel<number>; only?: "pact_weapon" }
  /**
   * A natural roll this high or higher is a critical hit (Champion: 19). `with` limits it to the attacks made with a weapon, bare
   * hands or a spell (the books give Improved Critical to weapon attacks); absent, it covers every attack.
   */
  | { kind: "crit_range"; from: number; with?: AttackWith[] }
  /** The damage of the off-hand attack of two-weapon fighting adds the ability modifier even when it is positive (Two-Weapon Fighting). Read by `resolveOffhandAbilityDamage` alone. */
  | { kind: "offhand_damage" }
  /** Imposes a real condition on the bearer while active. */
  | { kind: "condition"; name: string; level?: number }
  | { kind: "prompt_save"; trigger: PromptTrigger; ability: AbilityKey; dc: Amount[]; on_fail: PassiveEffect[] }
  | { kind: "unlocks"; system: Unlock }
  /** Stays text, for what cannot be mechanised. */
  | { kind: "note"; text: string }
  /** Added: a hit on the bearer is a critical hit (Paralyzed, Unconscious: from within 5 ft). Use with `side: "against"`. */
  | { kind: "auto_crit_against"; within_feet?: number }
);

export type PassiveEffectKind = PassiveEffect["kind"];

export const PASSIVE_EFFECT_KINDS = [
  "d20_mode",
  "d20_bonus",
  "d20_floor",
  "ac_base",
  "ac_bonus",
  "ac_floor",
  "armor_restriction",
  "speed",
  "armor_speed_exempt",
  "size",
  "sense",
  "defense",
  "condition_immunity",
  "hp_max",
  "ability_score",
  "hp_max_multiply",
  "attacks_per_action",
  "crit_range",
  "offhand_damage",
  "condition",
  "prompt_save",
  "unlocks",
  "note",
  "auto_crit_against",
] as const satisfies readonly PassiveEffectKind[];

/** Where an effect came from, for the reason shown beside the number ("Disadvantage: Poisoned"). */
export type SourceKind = "feature" | "condition" | "item" | "rule" | "optional_rule" | "event" | "dm";

export interface EffectSource {
  kind: SourceKind;
  /** Stable: two effects with the same id are one source, so a bonus is counted once. */
  id: string;
  label: string;
  /** Added: the level in the granting class, for an amount that reads "of class" or a level table. */
  classLevel?: number;
  /**
   * Added: a source that counts only if its claim succeeds (a DM's ruling that ends at the next roll): `member` is the character
   * whose roll uses it up, `effect` the entry's id. The roll takes the claim before scoring; a lost claim leaves it out.
   */
  once?: { member: string; effect: string };
}

export type Sourced = { effect: PassiveEffect; source: EffectSource };

/** A resolver's answer: the number or mode, and every effect that moved it. */
export interface Resolved<T> {
  value: T;
  reasons: Sourced[];
}
