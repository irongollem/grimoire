import type { AbilityKey } from "../characterCreation.ts";
import type { SkillKey } from "../../types/party.types.ts";
import { SPELL_SCHOOLS, type SpellSchool } from "../../types/spellSchools.ts";
import {
  ACTIVATIONS,
  FEAT_CATEGORIES,
  OPTION_SETS,
  RECHARGES,
  RIDER_TARGETS,
  WILD_SHAPE_KEY,
  FEAT_ABILITY,
  type Activation,
  type ChoiceCount,
  type ChoicePick,
  type DamageRider,
  type FeatAbilityIncrease,
  type FeatCategory,
  type FeatPrerequisites,
  type FeatureChoice,
  type FeatureGrants,
  type FeatureSpellGrant,
  type FeatureMechanics,
  type FeatureScaling,
  type FeatureToggle,
  type FeatureUses,
  type OptionSet,
  type RiderDice,
  type RiderTarget,
  type SubAction,
  type UsesAmount,
  type UsesCost,
  type WeaponDiceRule,
} from "./mechanics.types.ts";
import { parseAddList, parseEffect } from "./effectParse.ts";
import { parsePassive } from "./parsePassive.ts";
import {
  ABILITY_KEYS,
  ARMOR_KINDS,
  isCount,
  isDice,
  isKey,
  isLevel,
  isMember,
  isNonEmptyString,
  isRecord,
  parseByLevel,
} from "./parsePrimitives.ts";

/**
 * Validation of `class_features.mechanics` jsonb (#976). The column is
 * written by the admin import and by homebrew editors, and read by the sheet,
 * the roller and level-up, so a malformed row must degrade to "that part does
 * nothing" with a message for the editor, never throw into a render.
 */

function parseBaseAmount(
  value: unknown,
  path: string,
  errors: string[],
): Exclude<UsesAmount, { kind: "unlimited_from" }> | null {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  switch (value.kind) {
    case "fixed":
      if (!isCount(value.value)) {
        errors.push(`${path}.value: expected a non-negative whole number`);
        return null;
      }
      return { kind: "fixed", value: value.value };
    case "by_level": {
      const values = parseByLevel(value.values, `${path}.values`, errors, isCount, "a non-negative whole number");
      return values ? { kind: "by_level", values } : null;
    }
    case "proficiency":
      return { kind: "proficiency" };
    case "ability_mod":
      if (!isMember(ABILITY_KEYS, value.ability)) {
        errors.push(`${path}.ability: unknown ability '${String(value.ability)}'`);
        return null;
      }
      if (!isCount(value.min)) {
        errors.push(`${path}.min: expected a non-negative whole number`);
        return null;
      }
      if (value.bonus === undefined) return { kind: "ability_mod", ability: value.ability, min: value.min };
      // The bonus may be negative; only a non-integer is malformed.
      if (typeof value.bonus !== "number" || !Number.isInteger(value.bonus)) {
        errors.push(`${path}.bonus: expected a whole number`);
        return null;
      }
      return { kind: "ability_mod", ability: value.ability, min: value.min, bonus: value.bonus };
    case "class_level":
      if (!isCount(value.multiplier) || value.multiplier < 1) {
        errors.push(`${path}.multiplier: expected a whole number of at least 1`);
        return null;
      }
      return { kind: "class_level", multiplier: value.multiplier };
    case "unlimited_from":
      errors.push(`${path}: unlimited_from cannot be nested inside unlimited_from`);
      return null;
    default:
      errors.push(`${path}: unknown kind '${String(value.kind)}'`);
      return null;
  }
}

function parseAmount(value: unknown, path: string, errors: string[]): UsesAmount | null {
  if (isRecord(value) && value.kind === "unlimited_from") {
    if (!isLevel(value.level)) {
      errors.push(`${path}.level: expected a level from 1 to 20`);
      return null;
    }
    const below = parseBaseAmount(value.below, `${path}.below`, errors);
    return below ? { kind: "unlimited_from", level: value.level, below } : null;
  }
  return parseBaseAmount(value, path, errors);
}

/** A spend from a pool by key. A bad one is dropped (the thing is then free), with a message for the editor. */
function parseUsesCost(value: unknown, path: string, errors: string[]): UsesCost | null {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  if (!isKey(value.key)) {
    errors.push(`${path}.key: must be lowercase letters, digits and underscores, starting with a letter`);
    return null;
  }
  if (typeof value.amount !== "number" || !Number.isInteger(value.amount) || value.amount < 1) {
    errors.push(`${path}.amount: expected a whole number of at least 1`);
    return null;
  }
  return { key: value.key, amount: value.amount };
}

function parseUses(value: unknown, errors: string[]): FeatureUses | null {
  const path = "uses";
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  if (!isKey(value.key)) {
    errors.push(`${path}.key: must be lowercase letters, digits and underscores, starting with a letter`);
    return null;
  }
  if (value.key === WILD_SHAPE_KEY) {
    errors.push(`${path}.key: '${WILD_SHAPE_KEY}' is reserved for the druid's Wild Shape uses`);
    return null;
  }
  if (!isNonEmptyString(value.label)) {
    errors.push(`${path}.label: expected a non-empty label`);
    return null;
  }
  if (!isMember(RECHARGES, value.recharge)) {
    errors.push(`${path}.recharge: unknown recharge '${String(value.recharge)}'`);
    return null;
  }
  const amount = parseAmount(value.amount, `${path}.amount`, errors);
  if (!amount) return null;
  if (typeof value.pool !== "boolean") {
    errors.push(`${path}.pool: expected true or false`);
    return null;
  }
  const uses: FeatureUses = {
    key: value.key,
    label: value.label,
    amount,
    recharge: value.recharge,
    pool: value.pool,
  };
  if (value.recharge_from !== undefined) {
    const rf = value.recharge_from;
    if (isRecord(rf) && isLevel(rf.level) && isMember(RECHARGES, rf.recharge)) {
      uses.recharge_from = { level: rf.level, recharge: rf.recharge };
    } else {
      errors.push(`${path}.recharge_from: expected { level: 1-20, recharge }`);
    }
  }
  if (value.short_rest_regain !== undefined) {
    if (isCount(value.short_rest_regain)) uses.short_rest_regain = value.short_rest_regain;
    else errors.push(`${path}.short_rest_regain: expected a non-negative whole number`);
  }
  if (value.free_spell !== undefined) {
    if (isNonEmptyString(value.free_spell)) uses.free_spell = value.free_spell;
    else errors.push(`${path}.free_spell: expected a spell id`);
  }
  return uses;
}

function parseScaling(value: unknown, errors: string[]): FeatureScaling | null {
  if (!isRecord(value)) {
    errors.push("scaling: expected an object");
    return null;
  }
  if (!isNonEmptyString(value.label)) {
    errors.push("scaling.label: expected a non-empty label");
    return null;
  }
  // Display values ("+2", "d8", "3d6"): not necessarily rollable, so any text is fine.
  const values = parseByLevel(value.values, "scaling.values", errors, isNonEmptyString, "a non-empty string");
  if (!values) return null;
  if (value.use === undefined) return { label: value.label, values };
  if (value.use !== "unarmed_die") {
    errors.push(`scaling.use: unknown use '${String(value.use)}'`);
    return { label: value.label, values };
  }
  return { label: value.label, values, use: "unarmed_die" };
}

function parseRiderDice(value: unknown, path: string, errors: string[]): RiderDice | null {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  switch (value.kind) {
    case "scaling":
      return { kind: "scaling" };
    case "flat": {
      const add = parseAddList(value.add, `${path}.add`, errors);
      if (!add) {
        errors.push(`${path}.add: a flat rider needs something to add`);
        return null;
      }
      if (value.min === undefined) return { kind: "flat", add };
      if (!isCount(value.min)) {
        errors.push(`${path}.min: expected a non-negative whole number`);
        return null;
      }
      return { kind: "flat", add, min: value.min };
    }
    case "fixed":
      if (!isDice(value.expression)) {
        errors.push(`${path}.expression: not a dice expression`);
        return null;
      }
      return { kind: "fixed", expression: value.expression };
    case "slot":
      if (!isDice(value.base)) {
        errors.push(`${path}.base: not a dice expression`);
        return null;
      }
      if (!isDice(value.per_level)) {
        errors.push(`${path}.per_level: not a dice expression`);
        return null;
      }
      if (!isLevel(value.base_level) || value.base_level > 9) {
        errors.push(`${path}.base_level: expected a spell slot level from 1 to 9`);
        return null;
      }
      if (!isCount(value.max_dice) || value.max_dice < 1) {
        errors.push(`${path}.max_dice: expected a whole number of at least 1`);
        return null;
      }
      return {
        kind: "slot",
        base: value.base,
        base_level: value.base_level,
        per_level: value.per_level,
        max_dice: value.max_dice,
      };
    default:
      errors.push(`${path}: unknown kind '${String(value.kind)}'`);
      return null;
  }
}

function parseRider(value: unknown, path: string, errors: string[]): DamageRider | null {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  if (!isNonEmptyString(value.label)) {
    errors.push(`${path}.label: expected a non-empty label`);
    return null;
  }
  if (!isMember(RIDER_TARGETS, value.applies_to)) {
    errors.push(`${path}.applies_to: unknown target '${String(value.applies_to)}'`);
    return null;
  }
  const applies_to: RiderTarget = value.applies_to;
  if (typeof value.once_per_turn !== "boolean") {
    errors.push(`${path}.once_per_turn: expected true or false`);
    return null;
  }
  const dice = parseRiderDice(value.dice, `${path}.dice`, errors);
  if (!dice) return null;
  const rider: DamageRider = { label: value.label, dice, applies_to, once_per_turn: value.once_per_turn };
  if (value.damage_type !== undefined) {
    if (isNonEmptyString(value.damage_type)) rider.damage_type = value.damage_type;
    else errors.push(`${path}.damage_type: expected a non-empty string`);
  }
  if (value.requires_toggle !== undefined) {
    // The toggle may be this feature's or another's (an archetype's "while
    // raging" rider needs the barbarian's Rage), as a cost may name another
    // feature's pool. A key the character has no toggle for is never on, so
    // the rider is never offered: unusable, never free.
    if (isNonEmptyString(value.requires_toggle)) rider.requires_toggle = value.requires_toggle;
    else {
      errors.push(`${path}.requires_toggle: expected a toggle key`);
      return null;
    }
  }
  if (value.auto !== undefined) {
    if (value.auto === true) rider.auto = true;
    else errors.push(`${path}.auto: expected true or left out`);
  }
  if (value.needs !== undefined) {
    if (value.needs === "advantage_or_adjacent_ally") rider.needs = value.needs;
    else errors.push(`${path}.needs: unknown condition '${String(value.needs)}'`);
  }
  if (value.against !== undefined) {
    if (Array.isArray(value.against) && value.against.length > 0 && value.against.every(isNonEmptyString)) rider.against = value.against;
    else errors.push(`${path}.against: expected a list of creature types`);
  }
  if (value.with !== undefined) {
    if (isNonEmptyString(value.with)) rider.with = value.with;
    else errors.push(`${path}.with: expected the label of another rider`);
  }
  if (value.cost !== undefined) {
    const cost = value.cost;
    if (isRecord(cost) && cost.kind === "spell_slot") {
      rider.cost = { kind: "spell_slot" };
      if (cost.spell !== undefined) {
        if (isNonEmptyString(cost.spell)) rider.cost.spell = cost.spell;
        else errors.push(`${path}.cost.spell: expected a spell id`);
      }
    } else if (isRecord(cost) && cost.kind === "uses") {
      const spent = parseUsesCost(cost, `${path}.cost`, errors);
      if (spent) rider.cost = { kind: "uses", ...spent };
    } else errors.push(`${path}.cost: expected spell_slot or uses`);
  }
  return rider;
}

const WEAPON_DICE_KEYS = ["applies_to", "which", "reroll_up_to", "treat_below_as"];

function parseWeaponDice(value: unknown, path: string, errors: string[]): WeaponDiceRule | null {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  const unknown = Object.keys(value).filter((k) => !WEAPON_DICE_KEYS.includes(k));
  if (unknown.length > 0) {
    errors.push(`${path}: unknown key '${unknown[0]}'`);
    return null;
  }
  if (!isMember(RIDER_TARGETS, value.applies_to)) {
    errors.push(`${path}.applies_to: unknown target '${String(value.applies_to)}'`);
    return null;
  }
  if (value.which !== "weapon" && value.which !== "all") {
    errors.push(`${path}.which: expected weapon or all`);
    return null;
  }
  const rule: WeaponDiceRule = { applies_to: value.applies_to, which: value.which };
  for (const key of ["reroll_up_to", "treat_below_as"] as const) {
    const n = value[key];
    if (n === undefined) continue;
    if (!isCount(n) || n < 1) {
      errors.push(`${path}.${key}: expected a whole number of at least 1`);
      return null;
    }
    rule[key] = n;
  }
  if (rule.reroll_up_to === undefined && rule.treat_below_as === undefined) {
    errors.push(`${path}: give reroll_up_to or treat_below_as, or the rule does nothing`);
    return null;
  }
  return rule;
}

function parseToggle(value: unknown, errors: string[]): FeatureToggle | null {
  if (!isRecord(value)) {
    errors.push("toggle: expected an object");
    return null;
  }
  if (!isKey(value.key)) {
    errors.push("toggle.key: must be lowercase letters, digits and underscores, starting with a letter");
    return null;
  }
  if (!isNonEmptyString(value.label)) {
    errors.push("toggle.label: expected a non-empty label");
    return null;
  }
  if (value.ends_on !== "short_rest" && value.ends_on !== "long_rest") {
    errors.push(`toggle.ends_on: unknown value '${String(value.ends_on)}'`);
    return null;
  }
  const toggle: FeatureToggle = { key: value.key, label: value.label, ends_on: value.ends_on };
  if (value.spends !== undefined) {
    const spends = parseUsesCost(value.spends, "toggle.spends", errors);
    if (spends) toggle.spends = spends;
  }
  if (value.condition !== undefined) {
    if (isNonEmptyString(value.condition)) toggle.condition = value.condition;
    else errors.push("toggle.condition: expected a condition name");
  }
  return toggle;
}

function parseActions(value: unknown, errors: string[]): SubAction[] | null {
  if (!Array.isArray(value)) {
    errors.push("actions: expected a list");
    return null;
  }
  const out: SubAction[] = [];
  value.forEach((item, i) => {
    const path = `actions[${i}]`;
    if (!isRecord(item)) {
      errors.push(`${path}: expected an object`);
      return;
    }
    if (!isNonEmptyString(item.name)) {
      errors.push(`${path}.name: expected a non-empty name`);
      return;
    }
    if (!isMember(ACTIVATIONS, item.activation)) {
      errors.push(`${path}.activation: unknown activation '${String(item.activation)}'`);
      return;
    }
    const action: SubAction = { name: item.name, activation: item.activation };
    if (item.spends !== undefined) {
      const spends = parseUsesCost(item.spends, `${path}.spends`, errors);
      if (spends) action.spends = spends;
    }
    if (item.effect !== undefined) {
      const effect = parseEffect(item.effect, `${path}.effect`, errors);
      if (effect) action.effect = effect;
    }
    out.push(action);
  });
  return out.length > 0 ? out : null;
}

function parsePick(value: unknown, path: string, errors: string[]): ChoicePick | null {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  switch (value.kind) {
    case "feat": {
      if (value.categories === null) return { kind: "feat", categories: null };
      if (!Array.isArray(value.categories)) {
        errors.push(`${path}.categories: expected a list or null`);
        return null;
      }
      const categories: FeatCategory[] = [];
      for (const c of value.categories) {
        if (isMember(FEAT_CATEGORIES, c)) categories.push(c);
        else errors.push(`${path}.categories: unknown category '${String(c)}'`);
      }
      return categories.length > 0 ? { kind: "feat", categories } : null;
    }
    case "asi_or_feat":
      return { kind: "asi_or_feat" };
    case "expertise":
      if (typeof value.thieves_tools !== "boolean") {
        errors.push(`${path}.thieves_tools: expected true or false`);
        return null;
      }
      return { kind: "expertise", thieves_tools: value.thieves_tools };
    case "skill": {
      if (!Array.isArray(value.from)) {
        errors.push(`${path}.from: expected a list of skills`);
        return null;
      }
      // Skill keys are validated by shape only: the skill list is data, not part of this contract.
      const from: SkillKey[] = [];
      for (const s of value.from) {
        if (isKey(s)) from.push(s as SkillKey);
        else errors.push(`${path}.from: '${String(s)}' is not a skill key`);
      }
      return { kind: "skill", from };
    }
    case "option": {
      if (!isMember(OPTION_SETS, value.set)) {
        errors.push(`${path}.set: unknown option set '${String(value.set)}'`);
        return null;
      }
      const set: OptionSet = value.set;
      return { kind: "option", set };
    }
    case "custom": {
      const options = Array.isArray(value.options) ? value.options.filter(isNonEmptyString) : [];
      if (options.length === 0) {
        errors.push(`${path}.options: a custom pick needs at least one non-empty option`);
        return null;
      }
      return { kind: "custom", options };
    }
    case "spell": {
      if (!Array.isArray(value.lists)) {
        errors.push(`${path}.lists: expected a list of class names`);
        return null;
      }
      // Empty means any class's list; a blank or repeated name is still a mistake.
      const lists = uniqueNames(value.lists);
      if (lists.length !== value.lists.length) {
        errors.push(`${path}.lists: expected non-empty, distinct class names`);
        return null;
      }
      if (typeof value.level !== "number" || !Number.isInteger(value.level) || value.level < 0 || value.level > 9) {
        errors.push(`${path}.level: expected a whole number from 0 (cantrips) to 9`);
        return null;
      }
      if (value.free_cast !== undefined && typeof value.free_cast !== "boolean") {
        errors.push(`${path}.free_cast: expected true or false`);
        return null;
      }
      let schools: SpellSchool[] | undefined;
      if (value.schools !== undefined) {
        const raw: unknown = value.schools;
        const known = Array.isArray(raw)
          ? raw.map((s) => (typeof s === "string" ? SPELL_SCHOOLS.find((k) => k === s.trim().toLowerCase()) : undefined))
          : [];
        const valid = known.filter((s): s is SpellSchool => s !== undefined);
        if (!Array.isArray(raw) || raw.length === 0 || valid.length !== raw.length || new Set(valid).size !== valid.length) {
          errors.push(`${path}.schools: expected a non-empty list of distinct spell schools (${SPELL_SCHOOLS.join(", ")})`);
          return null;
        }
        schools = valid;
      }
      const ability: unknown = value.casting_ability;
      if (ability !== undefined && ability !== FEAT_ABILITY && ability !== "int" && ability !== "wis" && ability !== "cha") {
        errors.push(`${path}.casting_ability: expected int, wis, cha or ${FEAT_ABILITY}`);
        return null;
      }
      // Absent reads as false, like every other "does not do that" flag.
      return {
        kind: "spell", lists, level: value.level, free_cast: value.free_cast === true,
        ...(schools ? { schools } : {}),
        ...(ability === undefined ? {} : { casting_ability: ability }),
      };
    }
    default:
      errors.push(`${path}: unknown kind '${String(value.kind)}'`);
      return null;
  }
}

/** Trimmed, non-empty, de-duplicated names; anything else is dropped. */
function uniqueNames(list: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const item of list) {
    if (!isNonEmptyString(item)) continue;
    const name = item.trim();
    if (name !== "" && !out.includes(name)) out.push(name);
  }
  return out;
}

function parseGrants(value: unknown, errors: string[]): FeatureGrants | null {
  if (!isRecord(value)) {
    errors.push("grants: expected an object");
    return null;
  }
  const grants: FeatureGrants = {};
  if (value.skills !== undefined) {
    if (!Array.isArray(value.skills)) errors.push("grants.skills: expected a list of skills");
    else {
      const skills: SkillKey[] = [];
      for (const s of value.skills) {
        if (!isKey(s)) errors.push(`grants.skills: '${String(s)}' is not a skill key`);
        else if (!skills.includes(s as SkillKey)) skills.push(s as SkillKey);
      }
      if (skills.length > 0) grants.skills = skills;
    }
  }
  for (const field of ["tools", "languages"] as const) {
    const raw = value[field];
    if (raw === undefined) continue;
    if (!Array.isArray(raw)) {
      errors.push(`grants.${field}: expected a list of names`);
      continue;
    }
    const names = uniqueNames(raw);
    if (names.length !== raw.length) errors.push(`grants.${field}: expected non-empty, distinct names`);
    if (names.length > 0) grants[field] = names;
  }
  if (value.spells !== undefined) {
    if (!Array.isArray(value.spells)) errors.push("grants.spells: expected a list of spell grants");
    else {
      const spells: FeatureSpellGrant[] = [];
      const seen = new Set<string>();
      value.spells.forEach((raw, index) => {
        const path = `grants.spells[${index}]`;
        if (!isRecord(raw)) {
          errors.push(`${path}: expected an object`);
          return;
        }
        if (!isNonEmptyString(raw.spell_id)) {
          errors.push(`${path}.spell_id: expected a spell id`);
          return;
        }
        const spellId = raw.spell_id.trim();
        if (seen.has(spellId)) {
          errors.push(`${path}.spell_id: '${spellId}' is granted more than once`);
          return;
        }
        const grant: FeatureSpellGrant = { spell_id: spellId };
        if (raw.level !== undefined) {
          if (isCount(raw.level) && raw.level >= 1 && raw.level <= 20) grant.level = raw.level;
          else errors.push(`${path}.level: expected a level from 1 to 20`);
        }
        if (raw.casting_ability !== undefined) {
          if (raw.casting_ability === FEAT_ABILITY || raw.casting_ability === "int" || raw.casting_ability === "wis" || raw.casting_ability === "cha") {
            grant.casting_ability = raw.casting_ability as FeatureSpellGrant["casting_ability"];
          } else errors.push(`${path}.casting_ability: expected an ability or feat_ability_increase`);
        }
        if (raw.free_cast !== undefined) {
          if (!isRecord(raw.free_cast)) errors.push(`${path}.free_cast: expected an object`);
          else if (!isCount(raw.free_cast.uses) || raw.free_cast.uses < 1) {
            errors.push(`${path}.free_cast.uses: expected a whole number of at least 1`);
          } else if (raw.free_cast.resets_on !== "short_rest" && raw.free_cast.resets_on !== "long_rest") {
            errors.push(`${path}.free_cast.resets_on: expected short_rest or long_rest`);
          } else grant.free_cast = { uses: raw.free_cast.uses, resets_on: raw.free_cast.resets_on };
        }
        seen.add(spellId);
        spells.push(grant);
      });
      if (spells.length > 0) grants.spells = spells;
    }
  }
  return Object.keys(grants).length > 0 ? grants : null;
}

function parseCount(value: unknown, path: string, errors: string[]): ChoiceCount | null {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  if (value.kind === "per_grant") {
    if (!isCount(value.amount) || value.amount < 1) {
      errors.push(`${path}.amount: expected a whole number of at least 1`);
      return null;
    }
    return { kind: "per_grant", amount: value.amount };
  }
  if (value.kind === "known") {
    const values = parseByLevel(value.values, `${path}.values`, errors, isCount, "a non-negative whole number");
    return values ? { kind: "known", values } : null;
  }
  errors.push(`${path}: unknown kind '${String(value.kind)}'`);
  return null;
}

function parseChoices(value: unknown, errors: string[]): FeatureChoice[] | null {
  if (!Array.isArray(value)) {
    errors.push("choices: expected a list");
    return null;
  }
  const out: FeatureChoice[] = [];
  const seen = new Set<string>();
  value.forEach((item, i) => {
    const path = `choices[${i}]`;
    if (!isRecord(item)) {
      errors.push(`${path}: expected an object`);
      return;
    }
    if (!isKey(item.key)) {
      errors.push(`${path}.key: must be lowercase letters, digits and underscores, starting with a letter`);
      return;
    }
    if (seen.has(item.key)) {
      errors.push(`${path}.key: '${item.key}' is used twice`);
      return;
    }
    if (!isNonEmptyString(item.label)) {
      errors.push(`${path}.label: expected a non-empty label`);
      return;
    }
    if (typeof item.replace_on_level_up !== "boolean") {
      errors.push(`${path}.replace_on_level_up: expected true or false`);
      return;
    }
    const pick = parsePick(item.pick, `${path}.pick`, errors);
    const count = parseCount(item.count, `${path}.count`, errors);
    if (!pick || !count) return;
    seen.add(item.key);
    out.push({ key: item.key, label: item.label, pick, count, replace_on_level_up: item.replace_on_level_up });
  });
  return out.length > 0 ? out : null;
}

export function parseMechanics(value: unknown): { mechanics: FeatureMechanics; errors: string[] } {
  const errors: string[] = [];
  const mechanics: FeatureMechanics = {};
  if (value === null || value === undefined) return { mechanics, errors };
  if (!isRecord(value)) {
    return { mechanics, errors: ["mechanics: expected an object"] };
  }

  if (value.activation !== undefined) {
    if (isMember(ACTIVATIONS, value.activation)) mechanics.activation = value.activation as Activation;
    else errors.push(`activation: unknown activation '${String(value.activation)}'`);
  }
  if (value.spends !== undefined) {
    const spends = parseUsesCost(value.spends, "spends", errors);
    if (spends) mechanics.spends = spends;
  }
  if (value.uses !== undefined) {
    const uses = parseUses(value.uses, errors);
    if (uses) mechanics.uses = uses;
  }
  if (value.scaling !== undefined) {
    const scaling = parseScaling(value.scaling, errors);
    if (scaling) mechanics.scaling = scaling;
  }
  if (value.toggle !== undefined) {
    const toggle = parseToggle(value.toggle, errors);
    if (toggle) mechanics.toggle = toggle;
  }
  if (value.riders !== undefined) {
    if (!Array.isArray(value.riders)) errors.push("riders: expected a list");
    else {
      const riders: DamageRider[] = [];
      value.riders.forEach((r, i) => {
        const rider = parseRider(r, `riders[${i}]`, errors);
        if (rider) riders.push(rider);
      });
      if (riders.length > 0) mechanics.riders = riders;
    }
  }
  if (value.weapon_dice !== undefined) {
    if (!Array.isArray(value.weapon_dice)) errors.push("weapon_dice: expected a list");
    else {
      const rules: WeaponDiceRule[] = [];
      value.weapon_dice.forEach((r, i) => {
        const rule = parseWeaponDice(r, `weapon_dice[${i}]`, errors);
        if (rule) rules.push(rule);
      });
      if (rules.length > 0) mechanics.weapon_dice = rules;
    }
  }
  if (value.actions !== undefined) {
    const actions = parseActions(value.actions, errors);
    if (actions) mechanics.actions = actions;
  }
  if (value.effect !== undefined) {
    const effect = parseEffect(value.effect, "effect", errors);
    if (effect) mechanics.effect = effect;
  }
  if (value.choices !== undefined) {
    const choices = parseChoices(value.choices, errors);
    if (choices) mechanics.choices = choices;
  }
  if (value.grants !== undefined) {
    const grants = parseGrants(value.grants, errors);
    if (grants) mechanics.grants = grants;
  }
  if (value.passive !== undefined) {
    const passive = parsePassive(value.passive, errors);
    if (passive) mechanics.passive = passive;
  }
  if (value.replaces !== undefined) {
    if (isNonEmptyString(value.replaces)) mechanics.replaces = value.replaces;
    else errors.push("replaces: expected a non-empty feature key");
  }
  if (value.replaces_class !== undefined) {
    if (isNonEmptyString(value.replaces_class)) mechanics.replaces_class = value.replaces_class;
    else errors.push("replaces_class: expected a non-empty class name");
  }
  if (value.option_of !== undefined) {
    const o = value.option_of;
    if (!isRecord(o) || !isMember(OPTION_SETS, o.set)) errors.push("option_of.set: expected a known option set");
    else if (typeof o.min_level !== "number" || !Number.isInteger(o.min_level) || o.min_level < 1) {
      errors.push("option_of.min_level: expected a positive whole number");
    } else mechanics.option_of = { set: o.set, min_level: o.min_level };
  }
  return { mechanics, errors };
}

export function parseFeatPrerequisites(value: unknown): FeatPrerequisites | null {
  if (!isRecord(value)) return null;
  const pre: FeatPrerequisites = {};
  if (isLevel(value.level)) pre.level = value.level;
  if (isRecord(value.abilities) && isRecord(value.abilities.any_of)) {
    const any_of: Partial<Record<AbilityKey, number>> = {};
    for (const key of ABILITY_KEYS) {
      const score = value.abilities.any_of[key];
      if (typeof score === "number" && Number.isInteger(score) && score >= 1 && score <= 30) any_of[key] = score;
    }
    if (Object.keys(any_of).length > 0) pre.abilities = { any_of };
  }
  if (value.spellcasting === true) pre.spellcasting = true;
  if (isMember(ARMOR_KINDS, value.armor)) pre.armor = value.armor;
  if (value.fighting_style_feature === true) pre.fighting_style_feature = true;
  return Object.keys(pre).length > 0 ? pre : null;
}

export function parseFeatAbilityIncrease(value: unknown): FeatAbilityIncrease | null {
  if (!isRecord(value)) return null;
  if (!Array.isArray(value.abilities)) return null;
  const abilities: AbilityKey[] = [];
  for (const a of value.abilities) {
    if (isMember(ABILITY_KEYS, a) && !abilities.includes(a)) abilities.push(a);
  }
  if (abilities.length === 0) return null;
  if (typeof value.amount !== "number" || !Number.isInteger(value.amount) || value.amount < 1) return null;
  if (typeof value.split !== "boolean") return null;
  if (typeof value.max !== "number" || !Number.isInteger(value.max) || value.max < 1 || value.max > 30) return null;
  // A split needs two abilities to split across, and the +1/+1 form needs an amount of 2.
  if (value.split && (abilities.length < 2 || value.amount !== 2)) return null;
  return { abilities, amount: value.amount, split: value.split, max: value.max };
}
