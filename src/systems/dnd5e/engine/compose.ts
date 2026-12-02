import type { RollMode } from "../dice/rollMode.ts";
import type { DefenseBypass } from "../../../types/statBlock.types.ts";
import type { AbilityKey, Amount, D20Roll, D20Test, DefenseLevel, EffectSource, Movement, SenseKind, Sourced, When } from "./effects.types.ts";
import { SIZE_CATEGORIES, type EngineSubject, type SizeCategory } from "./subject.types.ts";

/**
 * How effects combine (#911). Composition is fixed by phase, never by the order the sources were collected in, so a
 * feature granted later cannot flip what an earlier one decided. Everything here is pure and takes effects that have
 * already been filtered to the ones that apply (`holds`, `matchesD20`); `resolve.ts` does the filtering.
 */

export function abilityMod(subject: EngineSubject, ability: AbilityKey): number {
  return Math.floor((subject.abilityScores[ability] - 10) / 2);
}

/** The value at the nearest listed level at or below `level`; null below the first listed one. */
export function atLevel(values: Readonly<Record<string, number>>, level: number): number | null {
  let best: number | null = null;
  let bestLevel = 0;
  for (const [key, value] of Object.entries(values)) {
    const at = Number(key);
    if (at <= level && at > bestLevel) {
      best = value;
      bestLevel = at;
    }
  }
  return best;
}

/** The level an amount or a table reads for an effect: the granting class's when the source knows it, else the character's. */
function levelOf(subject: EngineSubject, source: EffectSource | undefined): number {
  return source?.classLevel ?? subject.level;
}

/** What an `Amount` comes to for this creature, for the effect of `source`. */
export function amountValue(amount: Amount, subject: EngineSubject, source?: EffectSource): number {
  switch (amount.kind) {
    case "flat": return amount.value;
    case "ability": return abilityMod(subject, amount.ability);
    case "proficiency": return Math.floor(subject.proficiencyBonus * (amount.multiplier ?? 1));
    case "level": return (amount.per ?? 1) * (amount.of === "character" ? subject.level : levelOf(subject, source));
    case "by_level": return atLevel(amount.values, levelOf(subject, source)) ?? 0;
    case "tracker": return (source && subject.trackers?.[source.id]) || 0;
  }
}

/** A list of amounts, summed. */
export function sumAmounts(amounts: readonly Amount[], subject: EngineSubject, source?: EffectSource): number {
  return amounts.reduce((sum, a) => sum + amountValue(a, subject, source), 0);
}

/** Whether every part of a `when` holds for this creature. No `when` always holds. */
export function holds(when: When | undefined, subject: EngineSubject, ruleset?: "2014" | "2024"): boolean {
  if (!when) return true;
  // Worn gear that is not known is not "none worn": an effect that asks about it does not hold (`awaitsWorn` offers it).
  if (subject.wornUnknown === true && (when.armor !== undefined || when.shield !== undefined)) return false;
  if (when.armor !== undefined) {
    const ok =
      when.armor === "not_heavy"
        ? subject.armor !== "heavy"
        : when.armor === "light_or_none"
          ? subject.armor === "none" || subject.armor === "light"
          : when.armor === "any"
            ? subject.armor !== "none"
            : when.armor === subject.armor;
    if (!ok) return false;
  }
  if (when.strength_below !== undefined && !(subject.abilityScores.str < when.strength_below)) return false;
  if (when.shield !== undefined && when.shield !== (subject.shield !== null)) return false;
  if (when.toggle !== undefined && !subject.toggles.includes(when.toggle)) return false;
  if (when.condition !== undefined && !subject.conditions.some((c) => c.name === when.condition)) return false;
  if (when.ruleset !== undefined && when.ruleset !== ruleset) return false;
  // `equipped` and `attuned` belong to an item source: `gearEffects` (rules/armorClass.ts) decides them from the gear and takes them off before handing its effects in, so the engine never reads them.
  return true;
}

/** Whether an effect would hold if the creature's worn gear were known: it asks about armour or a shield, and nothing else stops it. */
export function awaitsWorn(when: When | undefined, subject: EngineSubject, ruleset?: "2014" | "2024"): boolean {
  if (when === undefined || subject.wornUnknown !== true || (when.armor === undefined && when.shield === undefined)) return false;
  const { armor: _armor, shield: _shield, ...rest } = when;
  return holds(rest, subject, ruleset);
}

const includesAny = (wanted: readonly string[], have: readonly string[] | undefined): boolean =>
  have !== undefined && have.some((h) => wanted.some((w) => w.toLowerCase() === h.toLowerCase()));

/**
 * Whether a filter covers a roll. A part the filter names but the roll does not state does not match, unless
 * `unstated` is "wildcard": then it does, which is how an effect that WOULD match once the roll's missing part is known
 * is found (`resolveD20`'s offers). A part the roll states and the filter contradicts never matches either way.
 * An initiative roll also counts as a Dex check, made without proficiency (so a Jack of All Trades that covers any
 * unproficient check covers it, and one that needs a skill does not); a concentration roll counts as a Con save and a
 * death save as a save. Those three state everything about themselves, so nothing of them is ever unstated.
 */
export function matchesD20(filter: D20Test, roll: D20Roll, unstated: "refuse" | "wildcard" = "refuse"): boolean {
  const open = unstated === "wildcard";
  switch (filter.roll) {
    case "any":
      return true;
    case "attack": {
      if (roll.roll !== "attack") return false;
      if (filter.delivery !== undefined && filter.delivery !== roll.delivery && !(open && roll.delivery === undefined)) return false;
      if (filter.with !== undefined && filter.with !== roll.with && !(open && roll.with === undefined)) return false;
      if (filter.weapon !== undefined && filter.weapon !== roll.weapon && !(open && roll.weapon === undefined)) return false;
      if (filter.within_five_feet !== undefined && filter.within_five_feet !== roll.within_five_feet && !(open && roll.within_five_feet === undefined)) return false;
      return true;
    }
    case "check": {
      if (roll.roll !== "check" && roll.roll !== "initiative") return false;
      const ability: AbilityKey | undefined = roll.roll === "initiative" ? "dex" : roll.ability;
      if (filter.abilities && (ability === undefined ? !open : !filter.abilities.includes(ability))) return false;
      const skill = roll.roll === "check" ? roll.skill : undefined;
      if (filter.skills && (roll.roll !== "check" || (skill === undefined ? !open : !filter.skills.includes(skill)))) return false;
      if (filter.skill_only && (roll.roll !== "check" || (skill === undefined && !open))) return false;
      if (filter.unproficient_only && roll.roll === "check" && (roll.proficient === undefined ? !open : roll.proficient !== false)) return false;
      return true;
    }
    case "save": {
      if (roll.roll !== "save" && roll.roll !== "concentration" && roll.roll !== "death_save") return false;
      const ability: AbilityKey | undefined = roll.roll === "concentration" ? "con" : roll.roll === "save" ? roll.ability : undefined;
      if (filter.abilities && (ability === undefined ? !(open && roll.roll === "save") : !filter.abilities.includes(ability))) return false;
      if (filter.against && (roll.roll !== "save" || (roll.against === undefined ? !open : !includesAny(filter.against, roll.against)))) return false;
      return true;
    }
    case "initiative":
    case "death_save":
    case "concentration":
      return roll.roll === filter.roll;
  }
}

/** What makes two sourced effects one: the same source's same effect. */
export function sourceKey(sourced: Sourced): string {
  return `${sourced.source.kind}:${sourced.source.id}:${JSON.stringify(sourced.effect)}`;
}

/** Drops a repeat of the same source's same effect, so one source counts once however many ways it was collected. */
export function dedupeBySource(effects: readonly Sourced[]): Sourced[] {
  const seen = new Set<string>();
  const out: Sourced[] = [];
  for (const sourced of effects) {
    const key = sourceKey(sourced);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(sourced);
  }
  return out;
}

// ── d20 ───────────────────────────────────────────────────────────────────────

/**
 * Collect every advantage and every disadvantage, then decide once: any of each is a straight roll, however many of
 * either there are and in whatever order they arrived.
 */
export function composeMode(effects: readonly Sourced[]): { mode: RollMode; reasons: Sourced[] } {
  const adv = effects.filter((s) => s.effect.kind === "d20_mode" && s.effect.mode === "advantage");
  const dis = effects.filter((s) => s.effect.kind === "d20_mode" && s.effect.mode === "disadvantage");
  const mode: RollMode = (adv.length > 0) === (dis.length > 0) ? "normal" : adv.length > 0 ? "advantage" : "disadvantage";
  return { mode, reasons: [...adv, ...dis] };
}

/** Flat bonuses summed and dice listed, each source once. */
export function composeBonus(effects: readonly Sourced[], subject: EngineSubject): { bonus: number; dice: string[]; reasons: Sourced[] } {
  const reasons = dedupeBySource(effects.filter((s) => s.effect.kind === "d20_bonus"));
  let bonus = 0;
  const dice: string[] = [];
  for (const { effect, source } of reasons) {
    if (effect.kind !== "d20_bonus") continue;
    bonus += sumAmounts(effect.add, subject, source);
    if (effect.dice !== undefined) dice.push(effect.dice);
  }
  return { bonus, dice, reasons };
}

/** The highest floor on a natural roll, or null when none. */
export function composeFloor(effects: readonly Sourced[]): { floor: number | null; reasons: Sourced[] } {
  let floor: number | null = null;
  let reasons: Sourced[] = [];
  for (const s of effects) {
    if (s.effect.kind !== "d20_floor") continue;
    if (floor === null || s.effect.min_die > floor) {
      floor = s.effect.min_die;
      reasons = [s];
    }
  }
  return { floor, reasons };
}

/** Whether a hit is automatically critical: any `auto_crit_against` that holds, within its distance. */
export function composeAutoCrit(effects: readonly Sourced[], withinFiveFeet: boolean | undefined): { value: boolean; reasons: Sourced[] } {
  const reasons = effects.filter((s) => s.effect.kind === "auto_crit_against" && (s.effect.within_feet === undefined || (s.effect.within_feet <= 5 && withinFiveFeet === true)));
  return { value: reasons.length > 0, reasons };
}

// ── AC ────────────────────────────────────────────────────────────────────────

/** One line of an AC breakdown. The lines of a result sum to its total. */
export interface AcPart {
  label: string;
  value: number;
}

export interface AcComposition {
  value: number;
  /** The breakdown, in order: the base and what it adds, the shield, each bonus, then what a floor lifted it by. */
  parts: AcPart[];
  /** The effects that moved the number: the base when an effect set it, the bonuses and the floors that lifted it. */
  reasons: Sourced[];
  /** The base that does not allow a shield, when it won while a shield was carried: the shield then counts for nothing. */
  shieldIgnoredBy: Sourced | null;
  /** How many `ac_base` effects were open to the creature, whether or not one won: 0 means the plain base is all it has. */
  baseEffects: number;
}

const ABILITY_NAMES: Record<AbilityKey, string> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};

/** The line an amount makes in a breakdown: an ability by its name, anything else by `fallback` (the effect's own label). */
function amountPart(amount: Amount, subject: EngineSubject, source: EffectSource, fallback: string): AcPart {
  const label = amount.kind === "ability" ? ABILITY_NAMES[amount.ability] : amount.kind === "proficiency" ? "Proficiency bonus" : fallback;
  return { label, value: amountValue(amount, subject, source) };
}

interface AcCandidate {
  parts: AcPart[];
  allowsShield: boolean;
  /** The effect that sets it; absent for worn armour and the plain base. */
  by?: Sourced;
}

const partsTotal = (parts: readonly AcPart[]): number => parts.reduce((sum, p) => sum + p.value, 0);

/** What worn body armour sets: its base, and the Dex it lets through (a cap limits the bonus, never a penalty). */
function armorCandidate(subject: EngineSubject, armor: NonNullable<EngineSubject["wornArmor"]>): AcCandidate {
  const parts: AcPart[] = [{ label: armor.label, value: armor.base }];
  if (armor.dexCap !== "none") {
    const mod = abilityMod(subject, "dex");
    parts.push({ label: ABILITY_NAMES.dex, value: armor.dexCap === null ? mod : Math.min(mod, armor.dexCap) });
  }
  return { parts, allowsShield: true };
}

/**
 * Armor Class by phase: the highest valid base, then the shield, the bonuses and the floors. The bases are worn body
 * armour (or the plain 10 + Dex when none is worn) and every `ac_base` effect that holds. A shield adds its bonus to a
 * base that allows one; a base that does not (a monk's Unarmored Defense) is compared without it, against the others with
 * it, so the highest total wins and the shield counts for nothing when the one that forbids it does. `effects` are the ones
 * whose `when` already holds.
 */
export function composeAc(effects: readonly Sourced[], subject: EngineSubject): AcComposition {
  const candidates: AcCandidate[] = [
    subject.wornArmor
      ? armorCandidate(subject, subject.wornArmor)
      : { parts: [{ label: "Base", value: 10 }, { label: ABILITY_NAMES.dex, value: abilityMod(subject, "dex") }], allowsShield: true },
  ];
  let baseEffects = 0;
  for (const s of effects) {
    if (s.effect.kind !== "ac_base") continue;
    baseEffects += 1;
    const { label, base, add, allows_shield } = s.effect;
    candidates.push({
      parts: [{ label, value: base }, ...add.map((a) => amountPart(a, subject, s.source, label))],
      allowsShield: allows_shield,
      by: s,
    });
  }
  const shieldBonus = subject.shield === null ? 0 : subject.shield.bonus;
  const totalWith = (c: AcCandidate): number => partsTotal(c.parts) + (c.allowsShield ? shieldBonus : 0);
  let chosen = candidates[0]!;
  for (const candidate of candidates) if (totalWith(candidate) > totalWith(chosen)) chosen = candidate;

  const parts = [...chosen.parts];
  const shieldCounts = chosen.allowsShield && subject.shield !== null;
  if (shieldCounts && subject.shield !== null) parts.push({ label: subject.shield.label, value: subject.shield.bonus });
  const reasons: Sourced[] = chosen.by ? [chosen.by] : [];

  const bonuses = dedupeBySource(effects.filter((s) => s.effect.kind === "ac_bonus"));
  for (const { effect, source } of bonuses) {
    if (effect.kind === "ac_bonus") for (const a of effect.add) parts.push(amountPart(a, subject, source, source.label));
  }
  reasons.push(...bonuses);
  let value = partsTotal(parts);
  for (const s of effects) {
    if (s.effect.kind === "ac_floor" && s.effect.value > value) {
      parts.push({ label: s.source.label, value: s.effect.value - value });
      value = s.effect.value;
      reasons.push(s);
    }
  }
  return { value, parts, reasons, shieldIgnoredBy: subject.shield !== null && !chosen.allowsShield && chosen.by ? chosen.by : null, baseEffects };
}

// ── Speed ─────────────────────────────────────────────────────────────────────

/**
 * Speed by phase: the base, then `as_walk`, then every `add`, then every `multiply`, then the lowest `cap`, never below 0.
 * The result is whole feet, rounded down.
 *
 * `as_walk` ("a climb speed equal to your Speed") follows the walking speed WITH the adds that apply to walking (an `add` of
 * mode "walk" or "all"), and those adds are not counted a second time on top of it. A movement with a better base of its own
 * keeps it: the composed walk is compared with the movement's own base plus its adds, and the higher wins. An add of the
 * movement's own mode (a climb-only bonus) still joins afterwards.
 *
 * `armor_speed_exempt` (2014 Dwarf) drops a negative `add` that is conditioned on Strength (`when.strength_below`) and comes
 * from an item: the speed penalty of heavy armour the wearer is too weak for.
 */
export function composeSpeed(effects: readonly Sourced[], subject: EngineSubject, movement: Movement): { value: number; reasons: Sourced[] } {
  const exempt = effects.find((s) => s.effect.kind === "armor_speed_exempt");
  let exemptUsed = false;
  const speedOnly = effects.filter((s) => {
    if (s.effect.kind !== "speed") return false;
    if (exempt !== undefined && s.effect.op === "add" && s.source.kind === "item" && s.effect.when?.strength_below !== undefined && sumAmounts(s.effect.value, subject, s.source) < 0) {
      exemptUsed = true;
      return false;
    }
    return true;
  });
  const addsOf = (list: readonly Sourced[], modes: readonly (Movement | "all")[]): Sourced[] => list.filter((s) => s.effect.kind === "speed" && s.effect.op === "add" && modes.includes(s.effect.mode));
  const total = (list: readonly Sourced[]): number => list.reduce((sum, s) => sum + (s.effect.kind === "speed" ? sumAmounts(s.effect.value, subject, s.source) : 0), 0);
  const speedEffects = speedOnly.filter((s) => s.effect.kind === "speed" && (s.effect.mode === movement || s.effect.mode === "all"));
  let value = subject.speeds[movement] ?? 0;
  const reasons: Sourced[] = [];
  let adds = addsOf(speedEffects, [movement, "all"]);
  const asWalk = movement === "walk" ? undefined : speedEffects.find((s) => s.effect.kind === "speed" && s.effect.op === "as_walk" && s.effect.mode === movement);
  if (asWalk !== undefined) {
    const walkAdds = addsOf(speedOnly, ["walk", "all"]);
    const walkTotal = (subject.speeds.walk ?? 0) + total(walkAdds);
    if (walkTotal > value + total(adds)) {
      value = walkTotal;
      reasons.push(asWalk, ...walkAdds);
      adds = addsOf(speedEffects, [movement]);
    }
  }
  for (const s of adds) {
    value += total([s]);
    reasons.push(s);
  }
  for (const s of speedEffects) {
    if (s.effect.kind === "speed" && s.effect.op === "multiply") {
      value *= sumAmounts(s.effect.value, subject, s.source);
      reasons.push(s);
    }
  }
  value = Math.floor(value);
  let cap: { source: Sourced; value: number } | null = null;
  for (const s of speedEffects) {
    if (s.effect.kind !== "speed" || s.effect.op !== "cap") continue;
    const limit = sumAmounts(s.effect.value, subject, s.source);
    if (cap === null || limit < cap.value) cap = { source: s, value: limit };
  }
  if (cap !== null) {
    value = Math.min(value, cap.value);
    reasons.push(cap.source);
  }
  if (exempt !== undefined && exemptUsed) reasons.push(exempt);
  return { value: Math.max(0, value), reasons };
}

/**
 * Whether a speed cap of 0 holds for this movement: a condition that stops it ("Your Speed is 0", "can't move", 2014
 * Exhaustion 5). The question Dodging asks (it is lost at Speed 0) and the movement budget's first line; answered from the
 * same effects the speed itself is, so no list of conditions is kept beside them.
 */
export function composeSpeedStopped(effects: readonly Sourced[], subject: EngineSubject, movement: Movement): { value: boolean; reasons: Sourced[] } {
  const reasons = effects.filter(
    (s) => s.effect.kind === "speed" && s.effect.op === "cap" && (s.effect.mode === movement || s.effect.mode === "all") && sumAmounts(s.effect.value, subject, s.source) <= 0,
  );
  return { value: reasons.length > 0, reasons };
}

// ── Best value wins ───────────────────────────────────────────────────────────

/** Each sense at the best range any source gives, or the creature's own when that is better. */
export function composeSenses(effects: readonly Sourced[], base: EngineSubject["senses"]): { value: Partial<Record<SenseKind, number>>; reasons: Sourced[] } {
  const value: Partial<Record<SenseKind, number>> = { ...base };
  const winners = new Map<SenseKind, Sourced>();
  for (const s of effects) {
    if (s.effect.kind !== "sense") continue;
    if (s.effect.feet > (value[s.effect.sense] ?? 0)) {
      value[s.effect.sense] = s.effect.feet;
      winners.set(s.effect.sense, s);
    }
  }
  return { value, reasons: [...winners.values()] };
}

/**
 * The most attacks any source gives (its table read at the granting class level), never fewer than the base. An effect
 * limited with `only` counts only when that is the kind of attack being asked about.
 */
export function composeAttacks(effects: readonly Sourced[], subject: EngineSubject, base: number, only?: "pact_weapon"): { value: number; reasons: Sourced[] } {
  let value = base;
  let reasons: Sourced[] = [];
  for (const s of effects) {
    if (s.effect.kind !== "attacks_per_action") continue;
    if (s.effect.only !== undefined && s.effect.only !== only) continue;
    const count = atLevel(s.effect.count, levelOf(subject, s.source));
    if (count !== null && count > value) {
      value = count;
      reasons = [s];
    }
  }
  return { value, reasons };
}

/** The lowest natural roll that is a critical hit: 20, or lower where a source says so. */
export function composeCritRange(effects: readonly Sourced[], attackWith?: "weapon" | "unarmed" | "spell"): { value: number; reasons: Sourced[] } {
  let value = 20;
  let reasons: Sourced[] = [];
  for (const s of effects) {
    // An effect limited to some kinds of attack covers only an attack stated to be one of them.
    if (s.effect.kind === "crit_range" && s.effect.with !== undefined && (attackWith === undefined || !s.effect.with.includes(attackWith))) continue;
    if (s.effect.kind === "crit_range" && s.effect.from < value) {
      value = s.effect.from;
      reasons = [s];
    }
  }
  return { value, reasons };
}

/** The size the creature counts as for carrying: its own, moved up by the most any source gives, capped at the top. */
export function composeCarrySize(effects: readonly Sourced[], size: SizeCategory): { value: SizeCategory; reasons: Sourced[] } {
  let steps = 0;
  let reasons: Sourced[] = [];
  for (const s of effects) {
    if (s.effect.kind === "size" && s.effect.steps > steps) {
      steps = s.effect.steps;
      reasons = [s];
    }
  }
  const index = Math.min(SIZE_CATEGORIES.length - 1, SIZE_CATEGORIES.indexOf(size) + steps);
  return { value: SIZE_CATEGORIES[index] ?? size, reasons };
}

/**
 * The hit point maximum by phase: the `base` (hit dice and Constitution, as stored), then every `hp_max` add, each source once,
 * then every `hp_max_multiply`, rounded down and never below 1. Halving after the adds is the rule: Exhaustion halves the whole maximum.
 */
export function composeHpMax(effects: readonly Sourced[], subject: EngineSubject, base: number): { value: number; reasons: Sourced[] } {
  const reasons = dedupeBySource(effects.filter((s) => s.effect.kind === "hp_max" || s.effect.kind === "hp_max_multiply"));
  let value = base;
  for (const { effect, source } of reasons) if (effect.kind === "hp_max") value += sumAmounts(effect.add, subject, source);
  for (const { effect } of reasons) if (effect.kind === "hp_max_multiply") value *= effect.factor;
  return { value: Math.max(1, Math.floor(value)), reasons };
}

// ── Ability scores ────────────────────────────────────────────────────────────

const ABILITIES: readonly AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

/**
 * One ability's score from the stored `base`: each `add` raises it up to its own `max` (an item's "to a maximum of 20" limits
 * that item's increase, not another's), taken from the lowest cap up so every add gives what it can, and none lowers a score
 * already above its cap; then the largest of that and every `at_least` value. Each source counts once. Takes effects already
 * known to hold (`composeAbilityScores` filters them).
 */
export function composeAbilityScore(effects: readonly Sourced[], ability: AbilityKey, base: number): { value: number; reasons: Sourced[] } {
  const reasons = dedupeBySource(effects.filter((s) => s.effect.kind === "ability_score" && s.effect.ability === ability));
  const capOf = (s: Sourced): number => (s.effect.kind === "ability_score" && s.effect.max !== undefined ? s.effect.max : Infinity);
  const adds = reasons.filter((s) => s.effect.kind === "ability_score" && s.effect.op === "add").sort((x, y) => capOf(x) - capOf(y));
  let value = base;
  // Only what moved the number is a reason: an amulet the score already beat, or an add its cap swallowed, explains nothing.
  const moved: Sourced[] = [];
  for (const s of adds) {
    if (s.effect.kind !== "ability_score") continue;
    const next = Math.max(value, Math.min(value + s.effect.value, capOf(s)));
    if (next > value) moved.push(s);
    value = next;
  }
  let because: Sourced[] = moved;
  for (const s of reasons) {
    if (s.effect.kind === "ability_score" && s.effect.op === "at_least" && s.effect.value > value) {
      value = s.effect.value;
      because = [s];
    }
  }
  return { value, reasons: because };
}

/** All six scores from the stored ones, with the effects whose `when` holds for `subject`. */
export function composeAbilityScores(stored: Readonly<Record<AbilityKey, number>>, effects: readonly Sourced[], subject: EngineSubject, ruleset?: "2014" | "2024"): Record<AbilityKey, { value: number; reasons: Sourced[] }> {
  const applying = effects.filter((s) => s.effect.kind === "ability_score" && s.effect.side !== "against" && holds(s.effect.when, subject, ruleset));
  const out = {} as Record<AbilityKey, { value: number; reasons: Sourced[] }>;
  for (const ability of ABILITIES) out[ability] = composeAbilityScore(applying, ability, stored[ability]);
  return out;
}

// ── Union ─────────────────────────────────────────────────────────────────────

/** One damage defense a source gives, qualifiers kept: `damage_types` may be `["all"]`, `except` and `unless` as the effect says them. */
export type DamageDefenseGrant = {
  level: DefenseLevel;
  damage_types: string[];
  unless?: DefenseBypass[];
  except?: string[];
  source: EffectSource;
};

/** One condition a source makes the bearer immune to. */
export type ConditionImmunityGrant = { name: string; source: EffectSource };

/**
 * Every defense any source gives, one grant per source and effect, never merged: the qualifiers differ ("nonmagical" or not) and a
 * screen names the source of each. Several sources of one resistance still count once, which is `applyDefenses`' business.
 */
export interface Defenses {
  damage: DamageDefenseGrant[];
  conditions: ConditionImmunityGrant[];
}

/** Every resistance, vulnerability, immunity and condition immunity any source gives, a source's same effect once. */
export function composeDefenses(effects: readonly Sourced[]): { value: Defenses; reasons: Sourced[] } {
  const value: Defenses = { damage: [], conditions: [] };
  const reasons = dedupeBySource(effects.filter((s) => s.effect.kind === "defense" || s.effect.kind === "condition_immunity"));
  for (const { effect, source } of reasons) {
    if (effect.kind === "defense") {
      value.damage.push({
        level: effect.level,
        damage_types: [...effect.damage_types],
        ...(effect.unless === undefined ? {} : { unless: [...effect.unless] }),
        ...(effect.except === undefined ? {} : { except: [...effect.except] }),
        source,
      });
    } else if (effect.kind === "condition_immunity") {
      for (const name of effect.conditions) if (!value.conditions.some((c) => c.name === name && sameSource(c.source, source))) value.conditions.push({ name, source });
    }
  }
  return { value, reasons };
}

const sameSource = (a: EffectSource, b: EffectSource): boolean => a.kind === b.kind && a.id === b.id;
