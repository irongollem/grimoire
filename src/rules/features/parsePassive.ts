import {
  ABILITY_SCORE_OPS,
  ALL_DAMAGE,
  DEFENSE_LEVELS,
  MOVEMENTS,
  PROMPT_TRIGGERS,
  RESTRICTED_GEAR,
  ROLL_KINDS,
  SENSES,
  SPEED_OPS,
  ATTACK_WITHS,
  UNLOCK_SYSTEMS,
  WHEN_ARMORS,
  type Amount,
  type D20Test,
  type PassiveEffect,
  type Side,
  type When,
} from "../../systems/dnd5e/engine/effects.types.ts";
import { DAMAGE_TYPES } from "../../types/damage.types.ts";
import { SKILLS } from "../../types/party.types.ts";
import { DEFENSE_BYPASSES, SRD_CONDITION_NAMES, type DefenseBypass } from "../../types/statBlock.types.ts";
import { ABILITY_KEYS, isCount, isDice, isMember, isNonEmptyString, isRecord, parseByLevel, type Rec } from "./parsePrimitives.ts";

/**
 * `mechanics.passive` read from untrusted jsonb (#911). One effect at a time: a kind the engine does not know, or an
 * effect missing what its kind needs, is reported in `errors` and left out, never thrown, so a row written by a newer
 * app still loads in an older one with the effects it understands.
 */

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isAbility = (value: unknown): value is (typeof ABILITY_KEYS)[number] => isMember(ABILITY_KEYS, value);
const SKILL_KEYS: readonly string[] = SKILLS.map((s) => s.key);
const isSkill = (value: unknown): value is string => typeof value === "string" && SKILL_KEYS.includes(value);

function parseAmount(value: unknown, path: string, errors: string[]): Amount | null {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  switch (value.kind) {
    case "flat":
      if (isFiniteNumber(value.value)) return { kind: "flat", value: value.value };
      errors.push(`${path}.value: expected a number`);
      return null;
    case "ability":
      if (isAbility(value.ability)) return { kind: "ability", ability: value.ability };
      errors.push(`${path}.ability: unknown ability '${String(value.ability)}'`);
      return null;
    case "proficiency":
      if (value.multiplier === undefined) return { kind: "proficiency" };
      if (value.multiplier === 0.5 || value.multiplier === 1 || value.multiplier === 2) return { kind: "proficiency", multiplier: value.multiplier };
      errors.push(`${path}.multiplier: expected 0.5, 1 or 2`);
      return null;
    case "level": {
      if (value.of !== "class" && value.of !== "character") {
        errors.push(`${path}.of: expected class or character`);
        return null;
      }
      if (value.per === undefined) return { kind: "level", of: value.of };
      if (!isFiniteNumber(value.per)) {
        errors.push(`${path}.per: expected a number`);
        return null;
      }
      return { kind: "level", of: value.of, per: value.per };
    }
    case "by_level": {
      const values = parseByLevel(value.values, `${path}.values`, errors, isFiniteNumber, "a number");
      return values ? { kind: "by_level", values } : null;
    }
    case "tracker":
      return { kind: "tracker" };
    default:
      errors.push(`${path}.kind: unknown amount '${String(value.kind)}'`);
      return null;
  }
}

/** A list of amounts. A bad entry is reported and dropped; the list is null only when it is not a list. */
function parseAmounts(value: unknown, path: string, errors: string[]): Amount[] | null {
  if (!Array.isArray(value)) {
    errors.push(`${path}: expected a list`);
    return null;
  }
  const out: Amount[] = [];
  value.forEach((item, i) => {
    const amount = parseAmount(item, `${path}[${i}]`, errors);
    if (amount) out.push(amount);
  });
  return out;
}

function parseWhen(value: unknown, path: string, errors: string[]): When | null {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  const out: When = {};
  if (value.armor !== undefined) {
    if (!isMember(WHEN_ARMORS, value.armor)) {
      errors.push(`${path}.armor: expected none, light, medium, heavy, not_heavy, light_or_none or any`);
      return null;
    }
    out.armor = value.armor;
  }
  for (const key of ["shield", "equipped", "attuned"] as const) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== "boolean") {
      errors.push(`${path}.${key}: expected true or false`);
      return null;
    }
    out[key] = value[key];
  }
  for (const key of ["toggle", "condition"] as const) {
    if (value[key] === undefined) continue;
    if (!isNonEmptyString(value[key])) {
      errors.push(`${path}.${key}: expected a non-empty name`);
      return null;
    }
    out[key] = value[key];
  }
  if (value.strength_below !== undefined) {
    if (!isCount(value.strength_below) || value.strength_below < 1) {
      errors.push(`${path}.strength_below: expected a whole number above 0`);
      return null;
    }
    out.strength_below = value.strength_below;
  }
  if (value.ruleset !== undefined) {
    if (value.ruleset !== "2014" && value.ruleset !== "2024") {
      errors.push(`${path}.ruleset: expected 2014 or 2024`);
      return null;
    }
    out.ruleset = value.ruleset;
  }
  return out;
}

function listOf<T extends string>(value: unknown, valid: (v: unknown) => v is T, path: string, what: string, errors: string[]): T[] | null {
  if (!Array.isArray(value) || value.length === 0 || !value.every(valid)) {
    errors.push(`${path}: expected a list of ${what}`);
    return null;
  }
  return value as T[];
}

const isText = (value: unknown): value is string => isNonEmptyString(value);
const isDamageType = (value: unknown): value is string => isMember(DAMAGE_TYPES, value);
const isDefenseDamage = (value: unknown): value is string => value === ALL_DAMAGE || isDamageType(value);
const isBypass = (value: unknown): value is DefenseBypass => isMember(DEFENSE_BYPASSES, value);
/** The condition names the rules know to be immune to (`SRD_CONDITION_NAMES`, as the engine's condition table spells them): a stat block's condition immunities are the same closed list. */
const isSrdCondition = (value: unknown): value is string => isMember(SRD_CONDITION_NAMES, value);

function parseTest(value: unknown, path: string, errors: string[]): D20Test | null {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return null;
  }
  if (!isMember(ROLL_KINDS, value.roll)) {
    errors.push(`${path}.roll: unknown roll '${String(value.roll)}'`);
    return null;
  }
  switch (value.roll) {
    case "any":
    case "initiative":
    case "death_save":
    case "concentration":
      return { roll: value.roll };
    case "attack": {
      const out: Extract<D20Test, { roll: "attack" }> = { roll: "attack" };
      if (value.delivery !== undefined) {
        if (value.delivery !== "melee" && value.delivery !== "ranged") {
          errors.push(`${path}.delivery: expected melee or ranged`);
          return null;
        }
        out.delivery = value.delivery;
      }
      if (value.with !== undefined) {
        if (value.with !== "weapon" && value.with !== "spell" && value.with !== "unarmed") {
          errors.push(`${path}.with: expected weapon, spell or unarmed`);
          return null;
        }
        out.with = value.with;
      }
      if (value.weapon !== undefined) {
        if (value.weapon !== "melee" && value.weapon !== "ranged") {
          errors.push(`${path}.weapon: expected melee or ranged`);
          return null;
        }
        out.weapon = value.weapon;
      }
      if (value.within_five_feet !== undefined) {
        if (typeof value.within_five_feet !== "boolean") {
          errors.push(`${path}.within_five_feet: expected true or false`);
          return null;
        }
        out.within_five_feet = value.within_five_feet;
      }
      return out;
    }
    case "check": {
      const out: Extract<D20Test, { roll: "check" }> = { roll: "check" };
      if (value.abilities !== undefined) {
        const abilities = listOf(value.abilities, isAbility, `${path}.abilities`, "abilities", errors);
        if (!abilities) return null;
        out.abilities = abilities;
      }
      if (value.skills !== undefined) {
        const skills = listOf(value.skills, isSkill, `${path}.skills`, "skills", errors);
        if (!skills) return null;
        out.skills = skills as NonNullable<typeof out.skills>;
      }
      if (value.unproficient_only !== undefined) {
        if (typeof value.unproficient_only !== "boolean") {
          errors.push(`${path}.unproficient_only: expected true or false`);
          return null;
        }
        out.unproficient_only = value.unproficient_only;
      }
      if (value.skill_only !== undefined) {
        if (value.skill_only !== true) {
          errors.push(`${path}.skill_only: expected true`);
          return null;
        }
        out.skill_only = true;
      }
      return out;
    }
    case "save": {
      const out: Extract<D20Test, { roll: "save" }> = { roll: "save" };
      if (value.abilities !== undefined) {
        const abilities = listOf(value.abilities, isAbility, `${path}.abilities`, "abilities", errors);
        if (!abilities) return null;
        out.abilities = abilities;
      }
      if (value.against !== undefined) {
        const against = listOf(value.against, isText, `${path}.against`, "names", errors);
        if (!against) return null;
        out.against = against;
      }
      return out;
    }
  }
}

/** The kind-specific part of an effect, or null (with the reason in `errors`) when it is not usable. */
function parseBody(kind: string, v: Rec, path: string, errors: string[]): PassiveEffect | null {
  const bad = (what: string): null => {
    errors.push(`${path}.${what}`);
    return null;
  };
  const test = (): D20Test | null => parseTest(v.test, `${path}.test`, errors);
  switch (kind) {
    case "d20_mode": {
      if (v.mode !== "advantage" && v.mode !== "disadvantage") return bad("mode: expected advantage or disadvantage");
      const t = test();
      return t ? { kind, test: t, mode: v.mode } : null;
    }
    case "d20_bonus": {
      const t = test();
      const add = parseAmounts(v.add, `${path}.add`, errors);
      if (!t || !add) return null;
      const out: Extract<PassiveEffect, { kind: "d20_bonus" }> = { kind, test: t, add };
      if (v.dice !== undefined) {
        if (!isDice(v.dice)) return bad("dice: expected a dice expression like 1d4");
        out.dice = v.dice;
      }
      if (add.length === 0 && out.dice === undefined) return bad("add: expected a bonus, dice or both");
      return out;
    }
    case "d20_floor": {
      if (!isCount(v.min_die) || v.min_die < 1 || v.min_die > 20) return bad("min_die: expected a number from 1 to 20");
      const t = test();
      return t ? { kind, test: t, min_die: v.min_die } : null;
    }
    case "ac_base": {
      if (typeof v.label !== "string") return bad("label: expected text");
      if (!isCount(v.base)) return bad("base: expected a whole number");
      if (typeof v.allows_shield !== "boolean") return bad("allows_shield: expected true or false");
      const add = parseAmounts(v.add, `${path}.add`, errors);
      return add ? { kind, label: v.label, base: v.base, add, allows_shield: v.allows_shield } : null;
    }
    case "ac_bonus": {
      const add = parseAmounts(v.add, `${path}.add`, errors);
      if (!add) return null;
      return add.length > 0 ? { kind, add } : bad("add: expected at least one amount");
    }
    case "ac_floor":
      return isCount(v.value) ? { kind, value: v.value } : bad("value: expected a whole number");
    case "speed": {
      if (v.mode !== "all" && !isMember(MOVEMENTS, v.mode)) return bad(`mode: unknown movement '${String(v.mode)}'`);
      if (!isMember(SPEED_OPS, v.op)) return bad(`op: unknown operation '${String(v.op)}'`);
      const value = parseAmounts(v.value, `${path}.value`, errors);
      if (!value) return null;
      if (v.op !== "as_walk" && value.length === 0) return bad("value: expected at least one amount");
      return { kind, mode: v.mode as Movement | "all", op: v.op, value };
    }
    case "armor_speed_exempt":
      return { kind };
    case "size":
      if (v.purpose !== "carry") return bad("purpose: expected carry");
      return isCount(v.steps) && v.steps > 0 ? { kind, purpose: "carry", steps: v.steps } : bad("steps: expected a whole number above 0");
    case "sense":
      if (!isMember(SENSES, v.sense)) return bad(`sense: unknown sense '${String(v.sense)}'`);
      return isCount(v.feet) && v.feet > 0 ? { kind, sense: v.sense, feet: v.feet } : bad("feet: expected feet above 0");
    case "defense": {
      if (!isMember(DEFENSE_LEVELS, v.level)) return bad(`level: unknown level '${String(v.level)}'`);
      const damage_types = listOf(v.damage_types, isDefenseDamage, `${path}.damage_types`, `damage types (${DAMAGE_TYPES.join(", ")}) or "${ALL_DAMAGE}"`, errors);
      if (!damage_types) return null;
      // "all" stands alone: it already covers every type, so a list that adds to it says nothing and hides a mistake.
      if (damage_types.includes(ALL_DAMAGE) && damage_types.length > 1) return bad(`damage_types: "${ALL_DAMAGE}" cannot be listed with other types`);
      let except: string[] | undefined;
      if (v.except !== undefined) {
        if (!damage_types.includes(ALL_DAMAGE)) return bad(`except: only a defense to "${ALL_DAMAGE}" damage can leave types out`);
        const left = listOf(v.except, isDamageType, `${path}.except`, "damage types", errors);
        if (!left) return null;
        except = left;
      }
      let unless: DefenseBypass[] | undefined;
      if (v.unless !== undefined) {
        const bypasses = listOf(v.unless, isBypass, `${path}.unless`, `bypasses (${DEFENSE_BYPASSES.join(", ")})`, errors);
        if (!bypasses) return null;
        unless = bypasses;
      }
      return { kind, level: v.level, damage_types, ...(unless === undefined ? {} : { unless }), ...(except === undefined ? {} : { except }) };
    }
    case "condition_immunity": {
      const conditions = listOf(v.conditions, isSrdCondition, `${path}.conditions`, `SRD condition names (${SRD_CONDITION_NAMES.join(", ")})`, errors);
      return conditions ? { kind, conditions } : null;
    }
    case "hp_max": {
      const add = parseAmounts(v.add, `${path}.add`, errors);
      if (!add) return null;
      return add.length > 0 ? { kind, add } : bad("add: expected at least one amount");
    }
    case "ability_score": {
      if (!isAbility(v.ability)) return bad(`ability: unknown ability '${String(v.ability)}'`);
      if (!isMember(ABILITY_SCORE_OPS, v.op)) return bad(`op: expected at_least or add`);
      if (!isCount(v.value) || v.value < 1 || v.value > 30) return bad("value: expected a whole number from 1 to 30");
      if (v.max === undefined) return { kind, ability: v.ability, op: v.op, value: v.value };
      if (v.op !== "add") return bad("max: only an add can have a maximum");
      if (!isCount(v.max) || v.max < 1 || v.max > 30) return bad("max: expected a whole number from 1 to 30");
      return { kind, ability: v.ability, op: v.op, value: v.value, max: v.max };
    }
    case "hp_max_multiply":
      return isFiniteNumber(v.factor) && v.factor > 0 ? { kind, factor: v.factor } : bad("factor: expected a number above 0");
    case "attacks_per_action": {
      const count = parseByLevel(v.count, `${path}.count`, errors, (n): n is number => isCount(n) && n >= 1, "a whole number from 1");
      if (!count) return null;
      if (v.only !== undefined && v.only !== "pact_weapon") return bad("only: expected pact_weapon");
      return { kind, count, ...(v.only !== undefined ? { only: "pact_weapon" as const } : {}) };
    }
    case "crit_range": {
      if (!isCount(v.from) || v.from < 2 || v.from > 20) return bad("from: expected a number from 2 to 20");
      if (v.with === undefined) return { kind, from: v.from };
      if (!Array.isArray(v.with) || v.with.length === 0 || !v.with.every((w) => isMember(ATTACK_WITHS, w))) return bad("with: expected a list of weapon, unarmed or spell");
      return { kind, from: v.from, with: ATTACK_WITHS.filter((w) => (v.with as unknown[]).includes(w)) };
    }
    case "offhand_damage":
      return { kind };
    case "armor_restriction": {
      if (!Array.isArray(v.forbids) || v.forbids.length === 0 || !v.forbids.every((g) => isMember(RESTRICTED_GEAR, g))) return bad("forbids: expected a list of light, medium, heavy or shield");
      return { kind, forbids: v.forbids.filter((g) => isMember(RESTRICTED_GEAR, g)) };
    }
    case "condition": {
      if (!isNonEmptyString(v.name)) return bad("name: expected a condition name");
      if (v.level !== undefined && (!isCount(v.level) || v.level < 1 || v.level > 6)) return bad("level: expected 1 to 6");
      return { kind, name: v.name, ...(v.level !== undefined ? { level: v.level as number } : {}) };
    }
    case "prompt_save": {
      if (!isAbility(v.ability)) return bad(`ability: unknown ability '${String(v.ability)}'`);
      if (!isMember(PROMPT_TRIGGERS, v.trigger)) return bad(`trigger: unknown trigger '${String(v.trigger)}'`);
      const dc = parseAmounts(v.dc, `${path}.dc`, errors);
      if (!dc) return null;
      if (!Array.isArray(v.on_fail)) return bad("on_fail: expected a list");
      const on_fail = parsePassive(v.on_fail, errors, `${path}.on_fail`) ?? [];
      // A save whose every consequence was unreadable would prompt and do nothing: it is dropped like any other bad body.
      if (on_fail.length === 0 && v.on_fail.length > 0) return bad("on_fail: expected at least one readable effect");
      return { kind, trigger: v.trigger, ability: v.ability, dc, on_fail };
    }
    case "unlocks":
      return isMember(UNLOCK_SYSTEMS, v.system) ? { kind, system: v.system } : bad(`system: unknown system '${String(v.system)}'`);
    case "note":
      return isNonEmptyString(v.text) ? { kind, text: v.text } : bad("text: expected text");
    case "auto_crit_against":
      if (v.within_feet === undefined) return { kind };
      return isCount(v.within_feet) && v.within_feet > 0 ? { kind, within_feet: v.within_feet } : bad("within_feet: expected feet above 0");
    default:
      errors.push(`${path}.kind: unknown kind '${kind}'`);
      return null;
  }
}

type Movement = (typeof MOVEMENTS)[number];

/** `path` names the list in messages: "passive" at the top, the parent's `on_fail` inside a prompted save. */
export function parsePassive(value: unknown, errors: string[], listPath = "passive"): PassiveEffect[] | null {
  if (!Array.isArray(value)) {
    errors.push(`${listPath}: expected a list`);
    return null;
  }
  const out: PassiveEffect[] = [];
  value.forEach((item, i) => {
    const path = `${listPath}[${i}]`;
    if (!isRecord(item)) {
      errors.push(`${path}: expected an object`);
      return;
    }
    if (typeof item.kind !== "string") {
      errors.push(`${path}.kind: expected a kind`);
      return;
    }
    const body = parseBody(item.kind, item, path, errors);
    if (!body) return;
    const common: { when?: When; side?: Side } = {};
    if (item.when !== undefined) {
      const when = parseWhen(item.when, `${path}.when`, errors);
      if (!when) return;
      common.when = when;
    }
    if (item.side !== undefined) {
      if (item.side !== "by" && item.side !== "against") {
        errors.push(`${path}.side: expected by or against`);
        return;
      }
      common.side = item.side;
    }
    out.push({ ...body, ...common });
  });
  return out.length > 0 ? out : null;
}
