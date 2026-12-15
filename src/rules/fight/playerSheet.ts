// What the server needs of a player character to adjudicate against them (#1201, stage 4): the armour class the
// runner shows for them and the bonus on a saving throw. Both are worked out, never stored: the same pure rules the
// character sheet uses (`calculateAc` over worn gear, `savingThrowEntries` over the scores in effect), fed from rows
// the server read instead of the browser's caches. Pure, with no Vue, so an edge function can load it.

import type { PartyInventoryItem } from "../../types/inventory.types.ts";
import type { Item } from "../../types/item.types.ts";
import type { AbilityScores } from "../../types/multiclass.types.ts";
import type { WildshapeState } from "../../types/encounter.types.ts";
import type { MonsterStatBlock } from "../../types/monster.types.ts";
import type { PartyMember, SkillProficiencies } from "../../types/party.types.ts";
import type { CharacterClass } from "../../types/multiclass.types.ts";
import type { SpellcastingClassDefinitions } from "../spellcastingByClass.ts";
import type { SaveAbility } from "../../types/statBlock.types.ts";
import type { EngineFeature } from "../../systems/dnd5e/engine/subject.types.ts";
import type { D20Roll } from "../../systems/dnd5e/engine/effects.types.ts";
import { engineFeaturesOf } from "../features/classEngine.ts";
import type { AppliedCondition } from "../../types/condition.types.ts";
import { boonArmorClass } from "./boons.ts";
import { monsterArmorClass } from "./targeting.ts";
import { calculateAc, gearEffects, wearingOf, wornGearByMember } from "../armorClass.ts";
import { savingThrowEntries } from "../characterChecks.ts";
import { abilityMod } from "../abilityScore.ts";
import { NO_JACK, passiveScore, skillCheckAnswer } from "../skillCheck.ts";
import type { D20Creature, D20Extras } from "../d20.ts";
import { activeToggles, type GrantedFeature } from "../features/characterFeatures.ts";
import { ruleExtrasOf } from "../ruleEffects.ts";
import { sheetInForm } from "../wildshapeSheet.ts";
import type { BurdenLevel } from "../../lib/inventory/pack.ts";
import { characterHpMax, ownHpExtras, type HpMax } from "../hpMax.ts";

/**
 * The `party_members` columns this module reads, and no others. A character's classes are not among them: they are the
 * `character_classes` rows in `PlayerSheets.casting.classes`.
 */
export type PlayerSheetRow = Pick<
  PartyMember,
  | "id" | "ruleset" | "class_choices"
  | "str" | "dex" | "con" | "int" | "wis" | "cha"
  | "proficiency_bonus" | "saving_throw_proficiencies"
  // What an ally the server plays is built from (#1021): its walking speed and the attacks the player wrote on their sheet.
  | "speed" | "custom_attacks"
  // The slots an ally casts with, spent as they cast (#1021).
  | "spell_slots"
  // What the custom rules of its table do to the character now; every d20, the speed, the AC and the maximum read it.
  | "rule_effects"
> & {
  /** The levels the character has spent on classes: the sum of its `character_classes.levels`. The proficiency bonus falls back on it, and the spellcaster level an ally reads. */
  levels_spent: number;
  wildshape_state: WildshapeState | null;
  /**
   * The limited uses spent from the sheet (`resources_used`: Rage, Second Wind, Action Surge, Ki), spent by the features an ally
   * fights with (#1021). No entry is none spent; the maxima are the pools the held features give, never stored.
   */
  resources_used: PartyMember["resources_used"];
  /** The skills the character is proficient in: what a Stealth or Perception check adds (`playerSkillCheck`). Absent reads as none. */
  skill_proficiencies?: PartyMember["skill_proficiencies"];
  /** The DM's override of the carrying capacity, which the Encumbrance variant's bands follow (`playerBurdens`). */
  carry_capacity_override?: PartyMember["carry_capacity_override"];
};

/**
 * A Wild Shape form's stat block as the server reads it: always the three scores that replace the character's own (a
 * save needs no more), and the rest of the block (speed, attacks, traits) as the row holds it, which an ally the AI plays
 * fights with (`allyStatBlock`, #1021).
 */
export type FormStatBlock = Pick<AbilityScores, "str" | "dex" | "con"> & Partial<Omit<MonsterStatBlock, "str" | "dex" | "con">>;

/** A Wild Shape form's stat block, by the monster id the form names. */
export interface BeastScores {
  id: string;
  stat_block: FormStatBlock | null;
}

/**
 * One spell a character has, as the server reads it for an ally to cast (#1021): the `character_spells` columns the
 * ready-to-cast rule reads, with the spell's own name and level (the grant names it by id).
 */
export interface AllySpellRow {
  /** The `character_spells` row, which a cast of a daily-limited spell writes its remaining uses to. */
  id: string;
  party_member_id: string;
  name: string;
  level: number;
  is_known: boolean;
  is_prepared: boolean;
  always_prepared: boolean;
  /** "class" for a spell from a class; anything else is innate (a racial or item grant). */
  source_type: string;
  source_class_id: string | null;
  casting_ability: "int" | "wis" | "cha" | null;
  /** Innate casting: null is "at will", otherwise the uses a day. */
  uses_per_day: number | null;
  /** The uses left today of an innate spell with a daily limit; null reads as none, as the sheet reads it. */
  uses_remaining: number | null;
}

/** What an ally needs to cast: the spells they have, their class rows and the class definitions those rows are pinned to (`computeSpellcastingByClass`). */
export interface AllyCasting {
  spells: AllySpellRow[];
  classes: CharacterClass[];
  definitions: SpellcastingClassDefinitions;
}

/** No one in the sheets casts (a fight with no player in it, or a read that has no use for spells). */
export const NO_CASTING: AllyCasting = { spells: [], classes: [], definitions: { system: [], custom: [], subclasses: [] } };

/** Everything the server read about a fight's player characters. */
export interface PlayerSheets {
  members: PlayerSheetRow[];
  /** The campaign's inventory rows (those carried by these members matter). */
  inventory: PartyInventoryItem[];
  /** The items those rows reference, library rows already normalised. */
  items: Item[];
  /** The stat blocks of the forms the members are shaped into. */
  beasts: BeastScores[];
  /** The spells, classes and class definitions the allies cast from. */
  casting: AllyCasting;
  /**
   * The features each member holds (`grantedFeatures`), by member id: what their AC, their d20 rolls and everything they do in a
   * fight is read from (#911 wave 5a, 8). Required: a loader that forgets it is a type error. A member the server could not read has none.
   */
  granted: Readonly<Record<string, readonly GrantedFeature[]>>;
  /**
   * The maximum of each pool a feature spent from in this request, by member id then pool key (`settleFeatureSpend`). The sheet's
   * `resources_used` holds only what is spent, but the server needs the maximum to write it (`spend_from_sheet`), and the
   * spending feature is where it is known. Absent until something is spent.
   */
  poolMax?: Record<string, Record<string, number>>;
  /**
   * How burdened each member is, by id, when the campaign plays with the Encumbrance variant (`playerBurdens`): their d20 rolls and speed
   * read it. Absent when the rule is off. A member missing from it could not be weighed (its species was not read), and a burden is never guessed.
   */
  burdens?: Readonly<Record<string, BurdenLevel>>;
}

/** No one in the fight (or a read that has no use for sheets). */
export const NO_SHEETS: PlayerSheets = { members: [], inventory: [], items: [], beasts: [], casting: NO_CASTING, granted: {} };

/** The features this member holds, as granted. */
export function memberGranted(sheets: PlayerSheets, memberId: string): readonly GrantedFeature[] {
  if (!Object.hasOwn(sheets.granted, memberId)) return [];
  return sheets.granted[memberId];
}

/** What the engine reads of the features this member holds. */
export function memberFeatures(sheets: PlayerSheets, memberId: string): readonly EngineFeature[] {
  return engineFeaturesOf(memberGranted(sheets, memberId));
}

function memberRow(sheets: PlayerSheets, memberId: string): PlayerSheetRow | null {
  return sheets.members.find((m) => m.id === memberId) ?? null;
}

/**
 * The six scores this player rolls and fights with: the row's, what their worn gear and held features set or raise, and a Wild
 * Shape form's Str, Dex and Con over them. The one path every server reader takes (`sheetInForm`). Null when the row was not read.
 */
export function playerScores(sheets: PlayerSheets, memberId: string): AbilityScores | null {
  const member = memberRow(sheets, memberId);
  return member ? scoresOfRow(sheets, member) : null;
}

/** The row and its scores as they stand, a Wild Shape form's scores, proficiencies and printed numbers in them (`sheetInForm`). */
function rowInForm(sheets: PlayerSheets, member: PlayerSheetRow) {
  const form = member.wildshape_state;
  const block = form ? (sheets.beasts.find((b) => b.id === form.monster_id)?.stat_block ?? null) : null;
  const worn = wornGearByMember(sheets.inventory, sheets.items)[member.id] ?? [];
  return sheetInForm(member, block, { worn, features: memberFeatures(sheets, member.id) });
}

/** The same scores for a row the caller already holds. */
export function scoresOfRow(sheets: PlayerSheets, member: PlayerSheetRow): AbilityScores {
  return rowInForm(sheets, member).scores;
}

/**
 * The AC an attack on this player rolls against: the form's own while Wild Shaped (the beast's AC replaces the
 * character's, as `useMemberVitals` has it), otherwise the calculation over what they wear, the features they hold and
 * `conditions` (the combatant's own, as the fight holds them now). Either way the boons in `conditions` are in it, once.
 * Null when the character's row was not read, or the beast's AC is not a number.
 */
export function playerArmorClass(sheets: PlayerSheets, memberId: string, conditions: readonly AppliedCondition[]): number | null {
  const member = memberRow(sheets, memberId);
  if (!member) return null;
  if (member.wildshape_state) {
    const beast = monsterArmorClass(member.wildshape_state.beast_ac);
    return beast === null ? null : beast + boonArmorClass(conditions);
  }
  const gear = wornGearByMember(sheets.inventory, sheets.items)[member.id] ?? [];
  return calculateAc({ ...member, level: member.levels_spent, unspent_levels: 0 }, gear, memberFeatures(sheets, member.id), conditions).total;
}

/**
 * The bonus on this player's saving throw: the ability modifier from the scores in effect (a Wild Shape form's
 * STR, DEX and CON replace theirs) plus the proficiency bonus when they are proficient,  and nothing
 * else: what their gear and features add to the roll reaches it through the engine (`playerD20Extras`, whose `items` hold the
 * gear's effects), once, so no bonus is counted here as well. Null when the character's row was not read.
 */
export function playerSaveBonus(sheets: PlayerSheets, memberId: string, ability: SaveAbility): number | null {
  const row = memberRow(sheets, memberId);
  if (!row) return null;
  const { member, scores } = rowInForm(sheets, row);
  const entry = savingThrowEntries(member, scores)?.[ability];
  return entry ? entry.bonus : null;
}

/**
 * The modifier of this player's ability score, for an ability check: from the scores in effect (a Wild Shape form's STR,
 * DEX and CON replace theirs). No proficiency is added: the sheet this reads holds no skill proficiencies, so a check
 * that names a skill is not one the server can work out for a player. Null when the character's row was not read.
 */
export function playerAbilityModifier(sheets: PlayerSheets, memberId: string, ability: SaveAbility): number | null {
  const scores = playerScores(sheets, memberId);
  return scores ? abilityMod(scores[ability]) : null;
}

/**
 * This player's skill check as the server rolls it (Stealth to hide, Perception to search): the number on the sheet before
 * any effect, and what the roll is (its ability, and whether it uses proficiency). Features, worn gear and custom rules reach
 * the die through the engine (`playerD20Extras`), once, so none is counted here; what the roll is comes from the same
 * derivation the sheet uses, so an effect that asks about it (Jack of All Trades) is judged alike. Null when the row was not read.
 */
export function playerSkillCheck(sheets: PlayerSheets, memberId: string, skill: keyof SkillProficiencies): { base: number; test: D20Roll } | null {
  const row = memberRow(sheets, memberId);
  if (!row) return null;
  const { member, scores } = rowInForm(sheets, row);
  const source = { ...scores, proficiency_bonus: member.proficiency_bonus, skill_proficiencies: member.skill_proficiencies, form_floors: member.form_floors };
  const answer = skillCheckAnswer(source, skill, NO_JACK);
  return answer === null ? null : { base: answer.base, test: { roll: "check", ability: answer.ability, skill, proficient: answer.proficient } };
}

/**
 * This player's passive score for a skill, by the same derivation the sheet uses (`passiveScore`, #1439): their features,
 * worn gear and custom rules in it, a DM's ruling for their next roll not. `fight` is what a fight adds: the combatant's
 * conditions and the effects of applied events. Null when the character's row was not read.
 */
export function playerPassiveScore(sheets: PlayerSheets, memberId: string, skill: keyof SkillProficiencies, fight: Partial<Pick<D20Creature, "conditions" | "rules">> = {}): number | null {
  const row = memberRow(sheets, memberId);
  if (!row) return null;
  const { member, scores } = rowInForm(sheets, row);
  const creature = playerD20Extras(sheets, memberId);
  const source = { ...scores, proficiency_bonus: member.proficiency_bonus, skill_proficiencies: member.skill_proficiencies, form_floors: member.form_floors };
  return passiveScore(source, skill, member.ruleset, { ...creature, conditions: fight.conditions ?? [], rules: [...(creature.rules ?? []), ...(fight.rules ?? [])] });
}

/**
 * What a player's features do to their d20 rolls (#911 wave 4 seam, filled in wave 5a): the features they hold, their level, proficiency
 * bonus and scores, with a Wild Shape form's STR, DEX and CON in place of their own, as the table's browser reads them
 * (`memberD20Extras`). Nothing for a character whose row was not read. `nextRoll`: the extras are for a roll the server makes for the
 * character now, so a DM's ruling for their next roll counts (the roll claims it; #1437 t11); every other reader leaves it off.
 */
export function playerD20Extras(sheets: PlayerSheets, memberId: string, options: { nextRoll?: boolean } = {}): D20Extras {
  const member = memberRow(sheets, memberId);
  if (!member) return {};
  const form = member.wildshape_state;
  // The gear's effects (a Ring of Protection's save bonus, noisy armour's Stealth); none while Wild Shaped, where the form wears nothing, as for armour class.
  const gear = form ? [] : (wornGearByMember(sheets.inventory, sheets.items)[member.id] ?? []);
  return {
    features: memberFeatures(sheets, memberId),
    items: gearEffects(gear).effects,
    ...ruleExtrasOf(member.rule_effects, options.nextRoll === true ? { nextRoll: true } : {}),
    // How burdened they are, under the Encumbrance variant: on the person, so a Wild Shape form keeps it.
    ...(sheets.burdens === undefined || sheets.burdens[member.id] === undefined ? {} : { burden: sheets.burdens[member.id] }),
    // What they wear, so an effect that asks about armour or a shield is judged true to life; nothing while Wild Shaped (the form wears none).
    ...(form ? {} : { wearing: wearingOf(gear) }),
    level: member.levels_spent,
    proficiencyBonus: member.proficiency_bonus,
    abilityScores: scoresOfRow(sheets, member),
    toggles: [...activeToggles(member.class_choices)],
  };
}

/**
 * A character's hit point maximum on the server: the stored `max_hp`, what the features and worn gear the sheets hold add, and the
 * conditions it carries (2014 Exhaustion 4 halves it). Null for a character whose row was not read: the caller then has only the stored number.
 */
export function playerHpMax(sheets: PlayerSheets, memberId: string, stored: { max_hp: number; conditions: readonly AppliedCondition[] }): HpMax | null {
  const member = memberRow(sheets, memberId);
  if (!member) return null;
  const gear = wornGearByMember(sheets.inventory, sheets.items)[member.id] ?? [];
  const extras = ownHpExtras({ member, levelsSpent: member.levels_spent, features: memberFeatures(sheets, memberId), gear, rules: member.rule_effects });
  return characterHpMax({ member: stored, creature: { ...extras, conditions: stored.conditions }, ruleset: member.ruleset });
}
