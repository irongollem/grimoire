/**
 * The structured half of a stat block (#1017).
 *
 * A monster's actions used to be prose only, and the runner read numbers out of
 * that prose with a regex at render time: the first "+N to hit", the first dice
 * group. It could not tell the main hit from a rider, read a save DC, or expand
 * Multiattack, and when it misread an action nothing said so. Each entry now
 * carries a `structured` payload beside its prose. The prose stays what the DM
 * reads; the structure is what the runner rolls from.
 *
 * Every structure is checked against its own prose (`checkActionAgainstProse`):
 * the bonus, dice, DC and damage types it claims must appear in the text. That
 * check applies whoever produced the structure, because Open5e's own structured
 * attack data is not trustworthy (its 2014 goblin Scimitar is typed thunder with
 * no damage bonus). A structure that fails becomes `kind: "other"` with a
 * `review` reason: no roll button rather than a wrong one.
 *
 * This module is imported by edge functions as well as the app, so it uses
 * relative `.ts` imports only.
 */
import type { WeaponExtraDamage } from "./itemRules.types.ts";
import type { ConditionEnds } from "./condition.types.ts";
import type { DamageType } from "./damage.types.ts";

/** Saving-throw abilities, lowercase three-letter codes. */
export const SAVE_ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export type SaveAbility = (typeof SAVE_ABILITIES)[number];

/**
 * The 15 SRD conditions a creature can be immune to. `CONDITIONS` in
 * `src/rules/conditions.ts` adds "Hidden", which is a tracking marker rather
 * than a condition and never appears in a stat block's immunities.
 */
export const SRD_CONDITION_NAMES = [
  "Blinded",
  "Charmed",
  "Deafened",
  "Exhaustion",
  "Frightened",
  "Grappled",
  "Incapacitated",
  "Invisible",
  "Paralyzed",
  "Petrified",
  "Poisoned",
  "Prone",
  "Restrained",
  "Stunned",
  "Unconscious",
] as const;
export type SrdConditionName = (typeof SRD_CONDITION_NAMES)[number];

/** One part of a damage roll, e.g. the "2d6 + 3 piercing" of a bite. */
export type DamagePart = {
  /** Dice expression as printed, normalised without spaces: "2d6+3", "1d8", or a flat "1". */
  dice: string;
  /** Null only when the prose names no type ("takes 1 damage"). */
  type: DamageType | null;
};

/** What an attack is made with, for the effects that ask (Archery: ranged weapon attacks). */
export const ATTACK_WITH = ["weapon", "spell", "unarmed"] as const;
export type AttackWith = (typeof ATTACK_WITH)[number];

export type AttackStructure = {
  delivery: "melee" | "ranged" | "melee_or_ranged";
  /** What it is made with, where the entry's author or builder knows it (a PC's weapon row, a cast spell). Absent: the rules read the prose line ("Melee Weapon Attack"), else the roll leaves it unstated. */
  with?: AttackWith;
  bonus: number;
  /** Feet. */
  reach?: number;
  /** Feet; `long` is the disadvantage band of a ranged attack. */
  range?: { normal: number; long?: number };
  /** Damage on a hit. The first part is the main hit; later parts are riders ("plus 7 (2d6) poison"). */
  hit: DamagePart[];
  /** What a character's weapon adds by its own magic (`WeaponBonuses`), set by the builder of the entry and never stored. Its attack and damage bonus are already in `bonus` and `hit`. */
  weapon?: { magical: boolean; critFrom: number; extra: WeaponExtraDamage[]; /** What the weapon is (Archery: "ranged weapons"): true for a bow, a sling or a dart, false for a dagger or a javelin, thrown or not. Absent where the builder does not know. */ ranged?: boolean };
};

export type SaveStructure = {
  ability: SaveAbility;
  dc: number;
  /** Damage on a failed save. Empty when the save only imposes an effect. */
  fail: DamagePart[];
  /** What a successful save takes of `fail`. "none" also covers saves with no damage at all. */
  success: "half" | "none";
  /** Conditions a failed save imposes outright, each with what ends it. */
  conditions: SaveCondition[];
};

/**
 * One condition a failed save imposes, and what ends it (#1055). Each condition
 * carries its own end because one save can end its conditions differently: the
 * Alp's "frightened and restrained for 1 minute ... ending the restrained condition
 * on itself on a success" ends Restrained on a repeat save and leaves Frightened
 * on its minute. One `ends` for the whole save could only say one of those.
 */
export type SaveCondition = {
  name: SrdConditionName;
  /** Absent: it lasts until removed. */
  ends?: SaveEnds;
  /**
   * Damage ends it, besides whatever `ends` says (2024 Charm Monster: "until the spell ends or until you or your allies
   * damage it"). `source_side`: damage from the one who imposed it or its side; `anyone`: any damage.
   */
  endsWhenHarmed?: "source_side" | "anyone";
  /**
   * The bearer can end it by spending its Action on an ability check against the caster's spell save DC (Black Tentacles:
   * "can use its action to make a Strength or Dexterity check (its choice)"). `abilities` are the choices; `skill` is the
   * one the text names for the check, if any.
   */
  breakFree?: { abilities: SaveAbility[]; skill?: BreakFreeSkill };
  /**
   * The bearer must spend its turns getting away from the one who imposed it (Fear: "must take the Dash action and move away
   * from you by the safest available route on each of its turns"). Written on the applied condition's `source`, because what it
   * flees from is the source creature.
   */
  mustFlee?: boolean;
};

/** The skills a spell's text names for breaking free (2024 Black Tentacles: Strength (Athletics)). */
export type BreakFreeSkill = "athletics" | "acrobatics";

/**
 * What ends one condition of a failed save, as the prose states it (#1050): an
 * `AppliedCondition.ends` without what the runtime adds. A save-ends repeat that is
 * this save again names only its edge; the save's own ability and DC are filled in
 * when the condition is applied, so editing the DC cannot leave a stale copy behind.
 * It names an ability and DC only when the repeat is another save ("...a DC 15
 * Dexterity saving throw... A blinded creature can make a DC 15 Constitution saving
 * throw at the end of each of its turns"), and `remaining` only when the prose also
 * caps it ("paralyzed for 1 minute. The target can repeat the saving throw..." is
 * save ends or 10 rounds, whichever comes first). `armed` is the turn hooks'
 * bookkeeping, never authored.
 */
export type SaveEnds =
  | Omit<Extract<ConditionEnds, { kind: "turn" }>, "armed">
  | Extract<ConditionEnds, { kind: "rounds" }>
  | (Pick<Extract<ConditionEnds, { kind: "save" }>, "kind" | "at"> &
      Partial<Pick<Extract<ConditionEnds, { kind: "save" }>, "ability" | "dc" | "remaining">>);

export type MultiattackStep = {
  /** The name of another entry in the same stat block, as printed ("Bite", "Claw"). */
  action: string;
  count: number;
};

/**
 * One choice of an "options" entry ("The dragon uses one of the following breath
 * weapons."). Each option is a complete attack or save; recharge, uses and
 * legendary cost belong to the entry that holds the options.
 */
export type ActionOption = {
  /** As printed ("Fire Breath", "Sleep Breath"). */
  name: string;
  kind: "attack" | "save";
  attack?: AttackStructure;
  save?: SaveStructure;
};

export type ActionKind = "attack" | "save" | "multiattack" | "options" | "other";

/**
 * Where a structure came from.
 * - `parsed`: the deterministic parser read it from the prose.
 * - `extracted`: an agent read it (backfill only), then it passed the prose check.
 * - `manual`: a DM set it in the editor. The parser never overwrites a manual structure.
 */
export type ActionStructureSource = "parsed" | "extracted" | "manual";

export type ActionStructure = {
  kind: ActionKind;
  /** Present when `kind` is "attack". */
  attack?: AttackStructure;
  /**
   * Present when `kind` is "save", and also on an attack whose hit forces a save
   * ("...must succeed on a DC 13 Constitution saving throw or be poisoned").
   */
  save?: SaveStructure;
  /** "Recharge 5–6" is { min: 5, max: 6 }; "Recharge 6" is { min: 6, max: 6 }. */
  recharge?: { min: number; max: number };
  uses?: { count: number; per: "day" | "short_rest" | "long_rest" };
  /** Present when `kind` is "multiattack"; empty when the composition could not be read. */
  multiattack?: MultiattackStep[];
  /** Present when `kind` is "options": the user picks one each time the action is used. Two or more. */
  options?: ActionOption[];
  /** Legendary actions only: how many of the pool this costs. */
  legendary_cost?: number;
  source: ActionStructureSource;
  /**
   * Set when the structure could not be verified against the prose: why, for
   * whoever reviews it. A structure with a `review` is always `kind: "other"`,
   * so the runner offers no roll for it until a DM sets it by hand.
   */
  review?: string;
};

/** One trait, action, reaction, legendary or lair entry of a stat block. */
export type StatBlockEntry = {
  name: string;
  /** Plain text, or a stored Tiptap JSON string. The display truth. */
  description: string;
  structured: ActionStructure;
};

/** What lets a damage defense be bypassed: "nonmagical" resistance is bypassed by magical damage. */
export const DEFENSE_BYPASSES = ["magical", "silvered", "adamantine"] as const;
export type DefenseBypass = (typeof DEFENSE_BYPASSES)[number];

/**
 * Damage types sharing one qualifier, e.g. "bludgeoning, piercing, and slashing
 * from nonmagical attacks that aren't silvered" is
 * `{ types: [bludgeoning, piercing, slashing], unless: ["magical", "silvered"] }`.
 */
export type DamageDefense = {
  types: DamageType[];
  /** The defense does not apply to damage with any of these properties. */
  unless?: DefenseBypass[];
  /** A qualifier that is not a bypass ("while in dim light"), kept for the DM to judge. */
  note?: string;
};

/** A stat block's resistances, immunities, vulnerabilities and condition immunities, typed. */
export type Defenses = {
  resistances: DamageDefense[];
  immunities: DamageDefense[];
  vulnerabilities: DamageDefense[];
  condition_immunities: SrdConditionName[];
  /** Source text that named no damage type or SRD condition ("damage from spells"), kept so nothing is lost. */
  notes?: string;
};

/** A fresh empty `Defenses`; a function so no caller can share (and mutate) another's arrays. */
export function emptyDefenses(): Defenses {
  return { resistances: [], immunities: [], vulnerabilities: [], condition_immunities: [] };
}
