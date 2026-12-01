// What a creature resists, is immune to, is vulnerable to and cannot be given as a condition: the one answer every damage roll and
// every save-imposed condition asks (#911 wave 6). The stat block's printed defenses, plus whatever the rule engine finds on the
// creature: a species trait, a class feature, a worn item, a boon, a condition (Rage, Petrified). Pure and edge-importable
// (relative `.ts` imports only): the browser's runner, the AI table's solo fight and the fight server all call it, so they
// answer the same for the same combatant.
import { ALL_DAMAGE, type DefenseLevel, type EffectSource } from "../../systems/dnd5e/engine/effects.types.ts";
import { resolveDefenses } from "../../systems/dnd5e/engine/resolve.ts";
import { DAMAGE_TYPES, type DamageType } from "../../types/damage.types.ts";
import type { RulesetKey } from "../../types/ruleset.types.ts";
import { SRD_CONDITION_NAMES, emptyDefenses, type DamageDefense, type Defenses, type SrdConditionName } from "../../types/statBlock.types.ts";
import { formatDefenseList } from "../statBlock/parseDefenses.ts";
import { d20Subject, type D20Creature } from "../d20.ts";

/** One thing a creature has, and where it came from: for the line on a sheet that says "Resistance to fire (Tiefling: Hellish Resistance)". */
export type DefenseGrant =
  | { level: DefenseLevel; defense: DamageDefense; source: EffectSource }
  | { level: "condition_immunity"; condition: SrdConditionName; source: EffectSource };

export interface CreatureDefenses {
  /** In the rules' own shape (`applyDefenses`, `filterImmuneConditions` read it): the block's, plus the engine's with "all" expanded. */
  defenses: Defenses;
  /** The same, one entry per source, for a screen to name them. The block's own are sourced to the block. */
  grants: DefenseGrant[];
}

/** The part of a stat block this reads: a Wild Shape form's block may hold no defenses (`FormStatBlock`). */
export type DefenseBlock = { defenses?: Defenses };

const isDamageType = (value: string): value is DamageType => (DAMAGE_TYPES as readonly string[]).includes(value);
const isSrdCondition = (value: string): value is SrdConditionName => (SRD_CONDITION_NAMES as readonly string[]).includes(value);

const PLURAL: Record<DefenseLevel, "resistances" | "immunities" | "vulnerabilities"> = {
  resistance: "resistances",
  immunity: "immunities",
  vulnerability: "vulnerabilities",
};

/**
 * `block` is the stat block the creature fights with (a monster's, an NPC's, a companion's, a Wild Shape form's), or null for a
 * character in its own shape. `creature` is its conditions plus what the fight knows of it (features, worn gear, toggles); while
 * what it wears is not known (`wearing: "unknown"`) an effect that asks about armor is not applied, as a d20 treats it.
 * Several sources of one defense never stack: `applyDefenses` counts a defense once however many entries name it.
 */
export function creatureDefenses(input: {
  block: DefenseBlock | null;
  /** What the block's own entries are called on a screen ("Stat block", "Wild Shape form"). */
  blockLabel?: string;
  creature: D20Creature;
  ruleset: RulesetKey;
}): CreatureDefenses {
  const { block, creature, ruleset } = input;
  const defenses = emptyDefenses();
  const grants: DefenseGrant[] = [];
  if (block !== null && block.defenses !== undefined) {
    const printed = block.defenses;
    const source: EffectSource = { kind: "rule", id: "stat-block", label: input.blockLabel === undefined ? "Stat block" : input.blockLabel };
    for (const level of ["resistance", "immunity", "vulnerability"] as const) {
      for (const defense of printed[PLURAL[level]]) {
        defenses[PLURAL[level]].push(defense);
        grants.push({ level, defense, source });
      }
    }
    for (const condition of printed.condition_immunities) {
      if (!defenses.condition_immunities.includes(condition)) defenses.condition_immunities.push(condition);
      grants.push({ level: "condition_immunity", condition, source });
    }
    if (printed.notes !== undefined) defenses.notes = printed.notes;
  }
  const { value } = resolveDefenses(d20Subject(creature), { ruleset });
  for (const grant of value.damage) {
    const left = grant.except === undefined ? [] : grant.except;
    const types = grant.damage_types.includes(ALL_DAMAGE) ? DAMAGE_TYPES.filter((t) => !left.includes(t)) : grant.damage_types.filter(isDamageType);
    if (types.length === 0) continue;
    const defense: DamageDefense = { types, ...(grant.unless === undefined ? {} : { unless: grant.unless }) };
    defenses[PLURAL[grant.level]].push(defense);
    grants.push({ level: grant.level, defense, source: grant.source });
  }
  for (const { name, source } of value.conditions) {
    if (!isSrdCondition(name)) continue;
    if (!defenses.condition_immunities.includes(name)) defenses.condition_immunities.push(name);
    grants.push({ level: "condition_immunity", condition: name, source });
  }
  return { defenses, grants };
}

/** One thing a creature has, worded, with every source that gives it: two sources of one resistance are one item with two names. */
export interface DefenseLineItem {
  text: string;
  sources: string[];
}

/** The items of one kind of defense, for a screen: "Resistances" with each. */
export interface DefenseLine {
  level: DefenseLevel | "condition_immunity";
  label: string;
  items: DefenseLineItem[];
}

const LINE_LABELS: Record<DefenseLine["level"], string> = {
  resistance: "Resistances",
  immunity: "Immunities",
  vulnerability: "Vulnerabilities",
  condition_immunity: "Condition immunities",
};

/** "all damage" or "all damage except psychic" when a defense covers (nearly) every type, else the types: so Petrified does not list thirteen words. */
function typesText(defense: DamageDefense): string {
  const left = DAMAGE_TYPES.filter((t) => !defense.types.includes(t));
  if (left.length >= 4) return formatDefenseList([defense]);
  const bypass = defense.unless === undefined ? "" : formatDefenseList([{ types: [], unless: defense.unless }]).trim();
  return `${left.length === 0 ? "all damage" : `all damage except ${left.join(", ")}`}${bypass === "" ? "" : ` ${bypass}`}`;
}

/**
 * The lines a sheet shows under "Defenses": resistances, immunities, vulnerabilities, condition immunities, in that order, each item
 * with the names of what gives it. A group with nothing in it is left out, so a creature with no defenses gets no lines at all.
 */
export function defenseLines(grants: readonly DefenseGrant[]): DefenseLine[] {
  const lines: DefenseLine[] = [];
  for (const level of ["resistance", "immunity", "vulnerability", "condition_immunity"] as const) {
    const items: DefenseLineItem[] = [];
    for (const grant of grants) {
      if (grant.level !== level) continue;
      const text = grant.level === "condition_immunity" ? grant.condition.toLowerCase() : typesText(grant.defense);
      const found = items.find((i) => i.text === text);
      if (found === undefined) items.push({ text, sources: [grant.source.label] });
      else if (!found.sources.includes(grant.source.label)) found.sources.push(grant.source.label);
    }
    if (items.length > 0) lines.push({ level, label: LINE_LABELS[level], items });
  }
  return lines;
}
