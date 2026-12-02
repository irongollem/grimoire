import {
  ALL_DAMAGE,
  ATTACK_WITHS,
  DEFENSE_LEVELS,
  MOVEMENTS,
  PROMPT_TRIGGERS,
  RESTRICTED_GEAR,
  ROLL_KINDS,
  SENSES,
  SPEED_OPS,
  UNLOCK_SYSTEMS,
  type Amount,
  type D20Test,
  type PassiveEffect,
  type PassiveEffectKind,
  type When,
} from "@/systems/dnd5e/engine/effects.types";
import { abilityScoreReading } from "@/systems/dnd5e/engine/reasons";
import { ABILITY_KEYS, ABILITY_LABELS } from "@/types/card.types";
import { formatDefenseList } from "@/rules/statBlock/parseDefenses";
import { DAMAGE_TYPES, type DamageType } from "@/types/damage.types";
import { DEFENSE_BYPASSES, SRD_CONDITION_NAMES } from "@/types/statBlock.types";

/**
 * The passive effects the mechanics editor can author (#911), as a registry: one entry per kind, with its label, its
 * fields, a blank to start from and its one-line reading. `PassiveFields.vue` renders whatever an entry lists, and
 * `mechanicsSummary` reads the same `describe`, so a later wave adds a kind by adding an entry here and a parser case,
 * not by editing the editor. `PASSIVE_KIND_SPECS` is a `Record` over every kind in the vocabulary, so a kind without
 * an entry does not compile.
 */

type Rec = Record<string, unknown>;
export type Option = { value: string; label: string };

function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ");
}
const options = (list: readonly string[], label: (v: string) => string = titleCase): Option[] => list.map((value) => ({ value, label: label(value) }));
const ability = (key: string): string => ABILITY_LABELS[key] ?? key;

export type FieldSpec = { key: string; label: string; hint?: string; showIf?: (effect: Rec) => boolean } & (
  | { type: "select"; options: Option[]; /** A blank choice: the key is left off. */ optional?: boolean }
  | { type: "number"; min?: number; max?: number; optional?: boolean; /** Any number, not only a whole one (a factor such as 0.5). */ decimal?: boolean }
  | { type: "text"; placeholder?: string; optional?: boolean }
  | { type: "strings"; placeholder?: string }
  | { type: "boolean" }
  /** A few ticks: the key holds the ticked options, in the order listed, and is left off when none are ticked. */
  | { type: "checks"; options: Option[] }
  | { type: "amounts" }
  | { type: "by_level" }
  | { type: "test" }
  | { type: "effects" }
);

export interface PassiveKindSpec {
  kind: PassiveEffectKind;
  label: string;
  hint: string;
  fields: FieldSpec[];
  /** The effect can point at the rolls made against the bearer (`side`). */
  side?: boolean;
  /** A new effect of this kind: valid once the blanks the DM can see are filled in. */
  blank: () => PassiveEffect;
  describe: (effect: PassiveEffect) => string;
}

// ── Amounts ───────────────────────────────────────────────────────────────────

export const AMOUNT_KIND_OPTIONS: Option[] = [
  { value: "flat", label: "A fixed number" },
  { value: "ability", label: "An ability modifier" },
  { value: "proficiency", label: "Proficiency bonus" },
  { value: "level", label: "A number per level" },
  { value: "by_level", label: "Changes by level" },
  { value: "tracker", label: "The custom rule's value" },
];

export function amountOfKind(kind: Amount["kind"]): Amount {
  switch (kind) {
    case "flat": return { kind: "flat", value: 1 };
    case "ability": return { kind: "ability", ability: "dex" };
    case "proficiency": return { kind: "proficiency" };
    case "level": return { kind: "level", of: "character", per: 1 };
    case "by_level": return { kind: "by_level", values: { "1": 1 } };
    case "tracker": return { kind: "tracker" };
  }
}

export function describeAmount(amount: Amount): string {
  switch (amount.kind) {
    case "flat": return String(amount.value);
    case "ability": return `${ability(amount.ability)} modifier`;
    case "proficiency": return amount.multiplier === 0.5 ? "half proficiency bonus" : amount.multiplier === 2 ? "double proficiency bonus" : "proficiency bonus";
    case "level": return `${amount.per ?? 1} per ${amount.of} level`;
    case "by_level": return Object.entries(amount.values).sort((a, b) => Number(a[0]) - Number(b[0])).map(([l, v]) => `${v} from level ${l}`).join(", ");
    case "tracker": return "the rule's value";
  }
}

export function describeAmounts(amounts: readonly Amount[]): string {
  return amounts.length > 0 ? amounts.map(describeAmount).join(" + ") : "0";
}

// ── d20 tests ─────────────────────────────────────────────────────────────────

const ROLL_LABELS: Record<(typeof ROLL_KINDS)[number], string> = {
  any: "Every d20 Test",
  attack: "Attack rolls",
  check: "Ability checks",
  save: "Saving throws",
  initiative: "Initiative",
  death_save: "Death saves",
  concentration: "Concentration saves",
};
export const ROLL_OPTIONS: Option[] = ROLL_KINDS.map((value) => ({ value, label: ROLL_LABELS[value] }));

/** A test of another roll kind; the abilities a check and a save share carry over. */
export function testOfRoll(roll: D20Test["roll"], from?: D20Test): D20Test {
  if (roll === "check" || roll === "save") {
    const abilities = from && (from.roll === "check" || from.roll === "save") ? from.abilities : undefined;
    return abilities ? { roll, abilities } : { roll };
  }
  return { roll };
}

export function describeTest(test: D20Test): string {
  const parts: string[] = [ROLL_LABELS[test.roll].toLowerCase()];
  if (test.roll === "attack") {
    if (test.delivery) parts.push(`(${test.delivery})`);
    if (test.with) parts.push(`with ${test.with}`);
    if (test.weapon) parts.push(`(${test.weapon} weapon)`);
    if (test.within_five_feet !== undefined) parts.push(test.within_five_feet ? "from within 5 ft" : "from beyond 5 ft");
  }
  if ((test.roll === "check" || test.roll === "save") && test.abilities) parts.push(test.abilities.map(ability).join("/"));
  if (test.roll === "check" && test.skills) parts.push(test.skills.map((s) => s.replace(/_/g, " ")).join(", "));
  if (test.roll === "check" && test.skill_only) parts.push("made with a skill");
  if (test.roll === "check" && test.unproficient_only) parts.push("you are not proficient in");
  if (test.roll === "save" && test.against) parts.push(`against ${test.against.join(", ")}`);
  return parts.join(" ");
}

// ── When ──────────────────────────────────────────────────────────────────────

export const ARMOR_OPTIONS: Option[] = [
  { value: "none", label: "No armor" },
  { value: "light", label: "Light armor" },
  { value: "medium", label: "Medium armor" },
  { value: "heavy", label: "Heavy armor" },
  { value: "not_heavy", label: "Any but heavy armor" },
  { value: "light_or_none", label: "Light armor or none" },
  { value: "any", label: "Any armor" },
];

const DEFENSE_DAMAGE_OPTIONS: Option[] = [{ value: ALL_DAMAGE, label: "All damage" }, ...options(DAMAGE_TYPES)];
const BYPASS_LABELS: Record<(typeof DEFENSE_BYPASSES)[number], string> = {
  magical: "Magical attacks",
  silvered: "Silvered weapons",
  adamantine: "Adamantine weapons",
};
const DEFENSE_BYPASS_OPTIONS: Option[] = DEFENSE_BYPASSES.map((value) => ({ value, label: BYPASS_LABELS[value] }));
const isDamageType = (value: string): value is DamageType => (DAMAGE_TYPES as readonly string[]).includes(value);

/** "Resistance to fire damage", "Resistance to all damage except psychic", "Resistance to bludgeoning, piercing, and slashing from nonmagical attacks". */
function describeDefense(e: Extract<PassiveEffect, { kind: "defense" }>): string {
  if (e.damage_types.length === 0) return "";
  const head = titleCase(e.level);
  if (e.damage_types.includes(ALL_DAMAGE)) {
    const left = e.except === undefined ? [] : e.except;
    const bypass = e.unless === undefined ? "" : formatDefenseList([{ types: [], unless: e.unless }]).trim();
    return `${head} to all damage${left.length > 0 ? ` except ${left.join(", ")}` : ""}${bypass === "" ? "" : ` ${bypass}`}`;
  }
  const types = e.damage_types.filter(isDamageType);
  if (e.unless === undefined || e.unless.length === 0) return `${head} to ${types.join(", ")} damage`;
  return `${head} to ${formatDefenseList([{ types, unless: e.unless }])}`;
}

/** What an `armor_restriction` can forbid, as the editor words it. */
export const RESTRICTED_GEAR_OPTIONS: Option[] = RESTRICTED_GEAR.map((value) => ({
  value,
  label: value === "shield" ? "Shields" : `${titleCase(value)} armor`,
}));

export function describeWhen(when: When | undefined): string {
  if (!when) return "";
  const parts: string[] = [];
  if (when.armor) parts.push(`armor: ${ARMOR_OPTIONS.find((o) => o.value === when.armor)?.label.toLowerCase() ?? when.armor}`);
  if (when.shield !== undefined) parts.push(when.shield ? "with a shield" : "without a shield");
  if (when.strength_below !== undefined) parts.push(`Strength below ${when.strength_below}`);
  if (when.toggle) parts.push(`while ${when.toggle} is on`);
  if (when.condition) parts.push(`while ${when.condition}`);
  if (when.ruleset) parts.push(`${when.ruleset} rules`);
  if (when.equipped === true) parts.push("equipped");
  if (when.equipped === false) parts.push("works without being worn");
  if (when.attuned) parts.push("needs attunement");
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}

// ── The kinds ─────────────────────────────────────────────────────────────────

const flat = (value: number): Amount => ({ kind: "flat", value });
const signed = (n: number): string => (n < 0 ? `${n}` : `+${n}`);
const against = (e: PassiveEffect): string => (e.side === "against" ? ", against the bearer" : "");
/** "+2" for a lone flat amount, else "+ DEX modifier + ...". */
const added = (amounts: readonly Amount[]): string => {
  const [only] = amounts;
  return amounts.length === 1 && only?.kind === "flat" ? signed(only.value) : `+ ${describeAmounts(amounts)}`;
};
/** A roll bonus in words: "+1", "+1d4", "+2 + 1d4", "half proficiency bonus". */
const bonusText = (add: readonly Amount[], dice: string | undefined): string => {
  if (add.length > 0) {
    const [only] = add;
    const numbers = add.length === 1 && only?.kind === "flat" ? signed(only.value) : describeAmounts(add);
    return dice === undefined ? numbers : `${numbers} + ${dice}`;
  }
  return dice === undefined ? "+0" : dice.startsWith("-") ? dice : `+${dice}`;
};

const SPECS: Record<PassiveEffectKind, Omit<PassiveKindSpec, "kind">> = {
  d20_mode: {
    label: "Advantage or disadvantage",
    hint: "On saves, checks or attacks. Any advantage and any disadvantage together make a straight roll.",
    side: true,
    fields: [
      { key: "mode", label: "Gives", type: "select", options: [{ value: "advantage", label: "Advantage" }, { value: "disadvantage", label: "Disadvantage" }] },
      { key: "test", label: "On", type: "test" },
    ],
    blank: () => ({ kind: "d20_mode", test: { roll: "any" }, mode: "advantage" }),
    describe: (e) => (e.kind === "d20_mode" ? `${titleCase(e.mode)} on ${describeTest(e.test)}${against(e)}` : ""),
  },
  d20_bonus: {
    label: "A bonus to a roll",
    hint: "Numbers, figures from the character, dice like 1d4, or both. Half the proficiency bonus is Jack of All Trades.",
    side: true,
    fields: [
      { key: "test", label: "On", type: "test" },
      { key: "add", label: "Bonus", type: "amounts" },
      { key: "dice", label: "Dice", type: "text", placeholder: "1d4", optional: true },
    ],
    blank: () => ({ kind: "d20_bonus", test: { roll: "any" }, add: [flat(1)] }),
    describe: (e) =>
      e.kind === "d20_bonus"
        ? `${bonusText(e.add, e.dice)} to ${describeTest(e.test)}${against(e)}`
        : "",
  },
  d20_floor: {
    label: "A floor on the natural roll",
    hint: "A roll lower than this counts as this (Reliable Talent: 10).",
    side: true,
    fields: [
      { key: "min_die", label: "Counts as at least", type: "number", min: 1, max: 20 },
      { key: "test", label: "On", type: "test" },
    ],
    blank: () => ({ kind: "d20_floor", test: { roll: "check" }, min_die: 10 }),
    describe: (e) => (e.kind === "d20_floor" ? `A roll below ${e.min_die} counts as ${e.min_die} on ${describeTest(e.test)}` : ""),
  },
  ac_base: {
    label: "A way to work out AC",
    hint: "A base plus amounts, like Unarmored Defense: 10 + DEX + CON. The best base wins.",
    fields: [
      { key: "label", label: "Name", type: "text", placeholder: "Unarmored Defense" },
      { key: "base", label: "Base", type: "number", min: 0 },
      { key: "add", label: "Plus", type: "amounts" },
      { key: "allows_shield", label: "Works while carrying a shield", type: "boolean" },
    ],
    blank: () => ({ kind: "ac_base", label: "", base: 10, add: [{ kind: "ability", ability: "dex" }], allows_shield: false }),
    describe: (e) => (e.kind === "ac_base" ? `AC ${e.base}${e.add.length > 0 ? ` + ${describeAmounts(e.add)}` : ""}${e.allows_shield ? ", shield allowed" : ", no shield"}` : ""),
  },
  ac_bonus: {
    label: "A bonus to AC",
    hint: "Added after the base.",
    fields: [{ key: "add", label: "Bonus", type: "amounts" }],
    blank: () => ({ kind: "ac_bonus", add: [flat(1)] }),
    describe: (e) => (e.kind === "ac_bonus" ? `${added(e.add)} AC` : ""),
  },
  ac_floor: {
    label: "A minimum AC",
    hint: "AC is never lower than this.",
    fields: [{ key: "value", label: "At least", type: "number", min: 0 }],
    blank: () => ({ kind: "ac_floor", value: 10 }),
    describe: (e) => (e.kind === "ac_floor" ? `AC at least ${e.value}` : ""),
  },
  armor_restriction: {
    label: "Can't use armor",
    hint: "Worn gear of these kinds adds nothing to armor class, like a tortle's shell.",
    fields: [{ key: "forbids", label: "Gear that adds nothing", type: "checks", options: RESTRICTED_GEAR_OPTIONS }],
    blank: () => ({ kind: "armor_restriction", forbids: ["heavy"] }),
    describe: (e) =>
      e.kind === "armor_restriction" && e.forbids.length > 0
        ? `Can't use ${RESTRICTED_GEAR_OPTIONS.filter((o) => e.forbids.some((g) => g === o.value)).map((o) => o.label.toLowerCase()).join(", ")}`
        : "",
  },
  speed: {
    label: "Speed",
    hint: "Added, multiplied, capped, or a movement that is at least the walking speed.",
    fields: [
      { key: "mode", label: "Movement", type: "select", options: [{ value: "all", label: "All of them" }, ...options(MOVEMENTS)] },
      { key: "op", label: "How", type: "select", options: options(SPEED_OPS, (m) => ({ add: "Add feet", multiply: "Multiply", cap: "Cap at", as_walk: "As fast as walking" })[m] ?? m) },
      { key: "value", label: "Amount", type: "amounts", showIf: (e) => e.op !== "as_walk" },
    ],
    blank: () => ({ kind: "speed", mode: "walk", op: "add", value: [flat(10)] }),
    describe: (e) => {
      if (e.kind !== "speed") return "";
      const what = e.mode === "all" ? "every" : e.mode;
      switch (e.op) {
        case "add": return `${added(e.value)} ft ${what} speed`;
        case "multiply": return `${what} speed x ${describeAmounts(e.value)}`;
        case "cap": return `${what} speed at most ${describeAmounts(e.value)} ft`;
        case "as_walk": return `${what} speed at least as fast as walking`;
      }
    },
  },
  armor_speed_exempt: {
    label: "Armor never slows",
    hint: "Heavy armor that asks for more Strength than the bearer has does not reduce speed (2014 Dwarf).",
    fields: [],
    blank: () => ({ kind: "armor_speed_exempt" }),
    describe: (e) => (e.kind === "armor_speed_exempt" ? "Speed is not reduced by wearing heavy armor" : ""),
  },
  size: {
    label: "Counts as larger for carrying",
    hint: "Powerful Build: one size larger.",
    fields: [{ key: "steps", label: "Sizes larger", type: "number", min: 1 }],
    blank: () => ({ kind: "size", purpose: "carry", steps: 1 }),
    describe: (e) => (e.kind === "size" ? `Counts as ${e.steps} size${e.steps === 1 ? "" : "s"} larger for carrying` : ""),
  },
  sense: {
    label: "A sense",
    hint: "The best range wins.",
    fields: [
      { key: "sense", label: "Sense", type: "select", options: options(SENSES) },
      { key: "feet", label: "Range in feet", type: "number", min: 5 },
    ],
    blank: () => ({ kind: "sense", sense: "darkvision", feet: 60 }),
    describe: (e) => (e.kind === "sense" ? `${titleCase(e.sense)} ${e.feet} ft` : ""),
  },
  defense: {
    label: "Resistance, vulnerability or immunity",
    hint: "To damage types. Tick All damage for every type, then untick the ones it leaves out under Except. Tick a way past it for a defense that magic or a silvered weapon gets through.",
    fields: [
      { key: "level", label: "Is", type: "select", options: options(DEFENSE_LEVELS) },
      { key: "damage_types", label: "Damage", type: "checks", options: DEFENSE_DAMAGE_OPTIONS },
      { key: "except", label: "Except", type: "checks", options: options(DAMAGE_TYPES), showIf: (e) => Array.isArray(e.damage_types) && e.damage_types.includes(ALL_DAMAGE) },
      { key: "unless", label: "Does not count against", type: "checks", options: DEFENSE_BYPASS_OPTIONS },
    ],
    blank: () => ({ kind: "defense", level: "resistance", damage_types: [] }),
    describe: (e) => (e.kind === "defense" ? describeDefense(e) : ""),
  },
  condition_immunity: {
    label: "Immune to a condition",
    hint: "A condition a save or an attack could impose.",
    fields: [{ key: "conditions", label: "Conditions", type: "checks", options: options(SRD_CONDITION_NAMES, (n) => n) }],
    blank: () => ({ kind: "condition_immunity", conditions: [] }),
    describe: (e) => (e.kind === "condition_immunity" && e.conditions.length > 0 ? `Immune to ${e.conditions.join(", ")}` : ""),
  },
  hp_max: {
    label: "Hit point maximum",
    hint: "Tough: 2 per level.",
    fields: [{ key: "add", label: "Adds", type: "amounts" }],
    blank: () => ({ kind: "hp_max", add: [{ kind: "level", of: "character", per: 1 }] }),
    describe: (e) => (e.kind === "hp_max" ? `Hit point maximum + ${describeAmounts(e.add)}` : ""),
  },
  ability_score: {
    label: "An ability score",
    hint: "At least: Amulet of Health sets Constitution to 19 unless it is higher. Add: raises the score, up to the maximum.",
    fields: [
      { key: "ability", label: "Ability", type: "select", options: options(ABILITY_KEYS, ability) },
      { key: "op", label: "How", type: "select", options: [{ value: "at_least", label: "At least" }, { value: "add", label: "Add" }] },
      { key: "value", label: "Value", type: "number", min: 1, max: 30 },
      { key: "max", label: "Maximum", type: "number", min: 1, max: 30, optional: true, showIf: (e) => e.op === "add" },
    ],
    blank: () => ({ kind: "ability_score", ability: "con", op: "at_least", value: 19 }),
    describe: (e) => abilityScoreReading(e),
  },
  hp_max_multiply: {
    label: "Hit point maximum multiplied",
    hint: "Applied after every addition, rounded down: 0.5 halves it (2014 Exhaustion 4).",
    fields: [{ key: "factor", label: "Factor", type: "number", min: 0.1, decimal: true }],
    blank: () => ({ kind: "hp_max_multiply", factor: 0.5 }),
    describe: (e) => (e.kind === "hp_max_multiply" ? `Hit point maximum x ${e.factor}` : ""),
  },
  attacks_per_action: {
    label: "Attacks per Attack action",
    hint: "The most any feature gives wins. The count is read at the class level.",
    fields: [
      { key: "count", label: "Attacks", type: "by_level" },
      { key: "only", label: "Only for", type: "select", options: [{ value: "pact_weapon", label: "A pact weapon" }], optional: true },
    ],
    blank: () => ({ kind: "attacks_per_action", count: { "1": 2 } }),
    describe: (e) =>
      e.kind === "attacks_per_action"
        ? `${Object.entries(e.count).sort((a, b) => Number(a[0]) - Number(b[0])).map(([l, n]) => `${n} attacks from level ${l}`).join(", ")}${e.only ? ", pact weapon only" : ""}`
        : "",
  },
  crit_range: {
    label: "Critical hit range",
    hint: "Champion: 19.",
    fields: [
      { key: "from", label: "A natural roll of at least", type: "number", min: 2, max: 20 },
      { key: "with", label: "Only attacks with", type: "checks", hint: "Leave all unticked for every attack.", options: options(ATTACK_WITHS, (w) => ({ weapon: "A weapon", unarmed: "Bare hands", spell: "A spell" })[w] ?? w) },
    ],
    blank: () => ({ kind: "crit_range", from: 19, with: ["weapon"] }),
    describe: (e) => (e.kind === "crit_range" ? `Critical hit on ${e.from}-20${e.with === undefined ? "" : `, ${e.with.join(" or ")} attacks only`}` : ""),
  },
  offhand_damage: {
    label: "Off-hand attack adds its ability modifier",
    hint: "Two-Weapon Fighting: the bonus-action attack with a second light weapon adds the modifier to its damage.",
    fields: [],
    blank: () => ({ kind: "offhand_damage" }),
    describe: (e) => (e.kind === "offhand_damage" ? "The off-hand attack of two-weapon fighting adds your ability modifier to its damage" : ""),
  },
  condition: {
    label: "Puts a condition on the bearer",
    hint: "The condition applies while this is in effect.",
    fields: [
      { key: "name", label: "Condition", type: "text", placeholder: "Exhaustion" },
      { key: "level", label: "Level", type: "number", min: 1, max: 6, optional: true, hint: "Exhaustion only." },
    ],
    blank: () => ({ kind: "condition", name: "" }),
    describe: (e) => (e.kind === "condition" && e.name !== "" ? `${e.name}${e.level === undefined ? "" : ` ${e.level}`}` : ""),
  },
  prompt_save: {
    label: "Asks for a saving throw",
    hint: "Prompted at the trigger. What happens on a failure is a list of effects.",
    fields: [
      { key: "trigger", label: "When", type: "select", options: options(PROMPT_TRIGGERS) },
      { key: "ability", label: "Save", type: "select", options: options(ABILITY_KEYS, ability) },
      { key: "dc", label: "DC", type: "amounts" },
      { key: "on_fail", label: "On a failure", type: "effects" },
    ],
    blank: () => ({
      kind: "prompt_save",
      trigger: "long_rest",
      ability: "con",
      dc: [flat(8), { kind: "proficiency" }, { kind: "ability", ability: "con" }],
      on_fail: [],
    }),
    describe: (e) =>
      e.kind === "prompt_save"
        ? `${ability(e.ability)} save, DC ${describeAmounts(e.dc)}, at ${titleCase(e.trigger).toLowerCase()}${e.on_fail.length > 0 ? `; on a failure: ${e.on_fail.map(describePassive).join("; ")}` : ""}`
        : "",
  },
  unlocks: {
    label: "Unlocks a capability",
    hint: "Something the character can do only while this holds.",
    fields: [{ key: "system", label: "Unlocks", type: "select", options: options(UNLOCK_SYSTEMS) }],
    blank: () => ({ kind: "unlocks", system: "disguise" }),
    describe: (e) => (e.kind === "unlocks" ? `Unlocks ${e.system.replace(/_/g, " ")}` : ""),
  },
  note: {
    label: "A reminder",
    hint: "Text for what the app cannot work out.",
    fields: [{ key: "text", label: "Reminder", type: "text" }],
    blank: () => ({ kind: "note", text: "" }),
    describe: (e) => (e.kind === "note" ? e.text : ""),
  },
  auto_crit_against: {
    label: "A hit on the bearer is a critical hit",
    hint: "Like Paralyzed: a hit from within 5 feet on the bearer.",
    fields: [{ key: "within_feet", label: "From within (feet)", type: "number", min: 1, optional: true, hint: "Blank means from any distance." }],
    blank: () => ({ kind: "auto_crit_against", side: "against", within_feet: 5 }),
    describe: (e) => (e.kind === "auto_crit_against" ? `A hit is a critical hit${e.within_feet === undefined ? "" : ` from within ${e.within_feet} ft`}${against(e)}` : ""),
  },
};

export const PASSIVE_KIND_SPECS: Record<PassiveEffectKind, PassiveKindSpec> = Object.fromEntries(
  Object.entries(SPECS).map(([kind, spec]) => [kind, { kind, ...spec }]),
) as Record<PassiveEffectKind, PassiveKindSpec>;

export const PASSIVE_KIND_OPTIONS: Option[] = Object.values(PASSIVE_KIND_SPECS).map((s) => ({ value: s.kind, label: s.label }));

export const SIDE_OPTIONS: Option[] = [
  { value: "by", label: "The bearer's own rolls" },
  { value: "against", label: "Rolls made against the bearer" },
];

/** One line for an effect, its `when` included; a kind whose text is still blank reads as the kind's name. */
export function describePassive(effect: PassiveEffect): string {
  const spec = PASSIVE_KIND_SPECS[effect.kind];
  return `${spec.describe(effect) || spec.label}${describeWhen(effect.when)}`;
}

/** A new effect of a kind, with its blank values. */
export function newPassive(kind: PassiveEffectKind): PassiveEffect {
  return PASSIVE_KIND_SPECS[kind].blank();
}

/** The same effect as another kind: what every kind shares (`when`, and `side` where the new kind has one) carries over. */
export function passiveOfKind(kind: PassiveEffectKind, from: PassiveEffect): PassiveEffect {
  const next = newPassive(kind);
  if (from.when) next.when = from.when;
  if (from.side && PASSIVE_KIND_SPECS[kind].side) next.side = from.side;
  return next;
}

/** `effect` with one field set; `undefined` (a cleared optional field) removes the key. */
export function withPassiveField(effect: PassiveEffect, key: string, value: unknown): PassiveEffect {
  const next: Rec = { ...effect };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next as unknown as PassiveEffect;
}

/** A list of keys, in the order of `order`; an emptied list is none. */
export function toggleInList<T extends string>(list: readonly T[] | undefined, value: T, on: boolean, order: readonly T[]): T[] | undefined {
  const set = new Set(list ?? []);
  if (on) set.add(value);
  else set.delete(value);
  const out = order.filter((v) => set.has(v));
  return out.length > 0 ? out : undefined;
}

/** `when` with one part set or cleared; an empty `when` is removed from the effect. */
export function withWhen(effect: PassiveEffect, key: keyof When, value: When[keyof When]): PassiveEffect {
  const when: Rec = { ...effect.when };
  if (value === undefined || value === "") delete when[key];
  else when[key] = value;
  return withPassiveField(effect, "when", Object.keys(when).length > 0 ? when : undefined);
}

/** A test with one part set or cleared (a list emptied is removed). */
export function withTestPart(test: D20Test, key: string, value: unknown): D20Test {
  const next: Rec = { ...test };
  if (value === undefined || (Array.isArray(value) && value.length === 0)) delete next[key];
  else next[key] = value;
  return next as unknown as D20Test;
}

/** A select's value, or undefined for the blank choice (the key is then left off). */
export function blankToUndefined(value: unknown): string | undefined {
  return String(value).trim() === "" ? undefined : String(value);
}

/** A count typed in a number field: blank or not a whole number is undefined, which the parser then reports. */
export function wholeNumberOrUndefined(value: unknown): number | undefined {
  const n = Number(value);
  return String(value).trim() === "" || !Number.isInteger(n) ? undefined : n;
}

/** A number typed in a decimal field: blank or not a number is undefined, which the parser then reports. */
export function numberOrUndefined(value: unknown): number | undefined {
  const n = Number(value);
  return String(value).trim() === "" || !Number.isFinite(n) ? undefined : n;
}

/** Splits "fire, cold" into names; blanks are dropped. */
export function namesFromText(text: string): string[] {
  return text.split(",").map((n) => n.trim()).filter((n) => n !== "");
}
