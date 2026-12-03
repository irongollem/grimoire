import type {
  ChoiceCount,
  ChoicePick,
  DamageRider,
  EffectAdd,
  FeatAbilityIncrease,
  FeatPrerequisites,
  FeatureChoice,
  FeatureEffect,
  FeatureMechanics,
  FeatureSpellGrant,
  FeatureUses,
  Recharge,
  RiderDice,
  UsesAmount,
  WeaponDiceRule,
} from "@/rules/features/mechanics.types";
import { FEAT_ABILITY } from "@/rules/features/mechanics.types";
import { ABILITY_LABELS } from "@/types/card.types";
import { ordinal } from "@/lib/ordinal";
import { ACTIVATION_LABELS } from "@/types/feature.types";
import { describePassive } from "./passiveKinds";
import { RIDER_TARGET_LABELS } from "./mechanicsDraft";

/**
 * The read view of mechanics: short labelled lines, never prose. The rules text
 * is the row's description; this is only what the sheet, roller and level-up
 * act on, so a DM can see at a glance what a feature does in the app.
 */
export interface SummaryGroup {
  heading: string;
  lines: string[];
}

const RECHARGE_TEXT: Record<Recharge, string> = {
  short: "a short rest",
  long: "a long rest",
  turn: "the start of your turn",
  dawn: "dawn",
};

const ability = (key: string): string => ABILITY_LABELS[key] ?? key;

export function describeAmount(amount: UsesAmount): string {
  switch (amount.kind) {
    case "fixed": return String(amount.value);
    case "by_level": {
      const steps = Object.entries(amount.values).sort((a, b) => Number(a[0]) - Number(b[0]));
      return steps.map(([level, value]) => `${value} from level ${level}`).join(", ");
    }
    case "proficiency": return "Proficiency bonus";
    case "ability_mod": {
      const bonus = amount.bonus ? ` + ${amount.bonus}` : "";
      return `${ability(amount.ability)} modifier${bonus}, at least ${amount.min}`;
    }
    case "class_level": return amount.multiplier === 1 ? "Class level" : `${amount.multiplier} x class level`;
    case "unlimited_from": return `Unlimited from level ${amount.level}, otherwise ${describeAmount(amount.below)}`;
  }
}

function describeUses(uses: FeatureUses): string[] {
  const lines = [`${uses.label || uses.key}: ${describeAmount(uses.amount)}`];
  let recharge = `Comes back on ${RECHARGE_TEXT[uses.recharge]}`;
  if (uses.short_rest_regain) recharge += `; a short rest gives back ${uses.short_rest_regain}`;
  if (uses.recharge_from) recharge += `; from level ${uses.recharge_from.level} on ${RECHARGE_TEXT[uses.recharge_from.recharge]}`;
  lines.push(recharge);
  if (uses.pool) lines.push("A pool spent in chosen amounts");
  if (uses.free_spell) lines.push(`A use casts ${uses.free_spell} without a spell slot`);
  return lines;
}

function describeDice(dice: RiderDice): string {
  switch (dice.kind) {
    case "scaling": return "the level table value";
    case "fixed": return dice.expression;
    case "flat": return `${dice.add.map(describeAdd).join(" + ")}${dice.min === undefined ? "" : ` (minimum ${dice.min})`}`;
    case "slot": return `${dice.base} at slot level ${dice.base_level}, +${dice.per_level} per level above, up to ${dice.max_dice} dice`;
  }
}

function describeRider(rider: DamageRider): string {
  const parts = [`${rider.label}: ${describeDice(rider.dice)}`];
  if (rider.damage_type) parts.push(rider.damage_type);
  if (rider.once_per_turn) parts.push("once per turn");
  if (rider.cost) parts.push(rider.cost.kind === "spell_slot" ? "spends a spell slot" : `spends ${rider.cost.amount} ${rider.cost.key}`);
  if (rider.auto) parts.push("applies by itself in a fight the app runs");
  if (rider.needs) parts.push("needs advantage or an enemy of the target beside it");
  if (rider.against) parts.push(`against ${joinNames(rider.against)}`);
  if (rider.with) parts.push(`added with ${rider.with}`);
  return parts.join(", ");
}

function describeWeaponDice(rule: WeaponDiceRule): string {
  const parts: string[] = [];
  if (rule.reroll_up_to !== undefined) parts.push(`reroll a ${rule.reroll_up_to === 1 ? "1" : `die of ${rule.reroll_up_to} or less`} once, keeping the new roll`);
  if (rule.treat_below_as !== undefined) parts.push(`count a die below ${rule.treat_below_as} as ${rule.treat_below_as}`);
  const whose = rule.which === "weapon" ? "the weapon's own dice" : "every damage die";
  return `${RIDER_TARGET_LABELS[rule.applies_to]}: ${parts.join(", ")} (${whose})`;
}

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

/** "cantrips from the Wizard list"; the count wording ("2 each time") is the caller's. */
function describeSpellPick(pick: Extract<ChoicePick, { kind: "spell" }>): string {
  const school = pick.schools?.length ? `${joinNames(pick.schools)} ` : "";
  const what = pick.level === 0 ? `${school}cantrips` : `${ordinal(pick.level)}-level ${school}spells`;
  const free = pick.free_cast && pick.level > 0 ? ", castable once per long rest without a slot" : "";
  const from = pick.lists.length === 0 ? "any class's list" : `the ${joinNames(pick.lists)} ${pick.lists.length === 1 ? "list" : "lists"}`;
  return `${what} from ${from}${free}`;
}

function describePick(pick: ChoicePick): string {
  switch (pick.kind) {
    case "feat": return pick.categories === null ? "a feat" : `a feat (${pick.categories.join(", ").replace(/_/g, " ")})`;
    case "asi_or_feat": return "Ability Score Improvement or a feat";
    case "expertise": return pick.thieves_tools ? "expertise (Thieves' Tools included)" : "expertise";
    case "skill": return pick.from.length === 0 ? "skill proficiencies" : `skill proficiencies (${pick.from.length} offered)`;
    case "option": return pick.set.replace(/_/g, " ");
    case "custom": return pick.options.length > 0 ? pick.options.join(", ") : "a custom list";
    case "spell": return describeSpellPick(pick);
  }
}

function describeCount(count: ChoiceCount): string {
  if (count.kind === "per_grant") return `${count.amount} each time`;
  const steps = Object.entries(count.values).sort((a, b) => Number(a[0]) - Number(b[0]));
  return steps.map(([level, n]) => `${n} known at ${level}`).join(", ");
}

function describeChoice(choice: FeatureChoice): string {
  const swap = choice.replace_on_level_up ? ", one may be swapped" : "";
  return `${choice.label || choice.key}: ${describePick(choice.pick)}, ${describeCount(choice.count)}${swap}`;
}

function describeSpellGrant(grant: FeatureSpellGrant, spellName: string): string {
  const parts = [spellName];
  if (grant.level !== undefined) parts.push(`from level ${grant.level}`);
  if (grant.casting_ability === FEAT_ABILITY) parts.push("uses the ability increased by this feat");
  else if (grant.casting_ability) parts.push(ability(grant.casting_ability));
  if (grant.free_cast) {
    const { uses, resets_on } = grant.free_cast;
    const rest = resets_on === "short_rest" ? "short rest" : "long rest";
    parts.push(`${uses} free ${uses === 1 ? "cast" : "casts"} per ${rest}`);
  }
  return parts.join(", ");
}

function describeAdd(add: EffectAdd): string {
  switch (add.kind) {
    case "ability": return `${ability(add.ability)} modifier`;
    case "proficiency": return "proficiency bonus";
    case "class_level": return "class level";
  }
}

/** One line per part of a roll: what it does, how it is aimed, what it deals. Levels are the granting class's. */
export function describeEffect(effect: FeatureEffect): string[] {
  const lines: string[] = [];
  if (effect.attack) {
    const range = effect.attack.range ? ` (${effect.attack.range})` : "";
    const bonus = effect.attack.ability === "spell"
      ? "the class's spell attack bonus"
      : `proficiency + ${effect.attack.ability === FEAT_ABILITY ? "the modifier of the ability this feat raised" : `${ability(effect.attack.ability)} modifier`}`;
    lines.push(`${effect.attack.delivery === "melee" ? "Melee" : "Ranged"} attack${range}, ${bonus}`);
  }
  if (effect.save) {
    const dc = effect.save.dc_ability === "spell"
      ? "the class's spell save DC"
      : `8 + proficiency + ${effect.save.dc_ability === FEAT_ABILITY ? "the modifier of the ability this feat raised" : `${ability(effect.save.dc_ability)} modifier`}`;
    lines.push(`${ability(effect.save.ability)} saving throw against ${dc}, ${effect.save.success === "half" ? "half damage on a success" : "no damage on a success"}`);
  }
  if (effect.dice) {
    const steps = Object.entries(effect.dice).sort((a, b) => Number(a[0]) - Number(b[0]));
    const verb = effect.kind === "heal" ? "Heals" : effect.kind === "temp_hp" ? "Grants temporary hit points:" : "Deals";
    const type = effect.damage_type ? ` ${effect.damage_type}` : "";
    const extra = effect.add && effect.add.length > 0 ? `, plus ${effect.add.map(describeAdd).join(" and ")}` : "";
    const floor = effect.min === undefined ? "" : ` (minimum ${effect.min})`;
    lines.push(`${verb} ${steps.map(([level, dice]) => `${dice} from level ${level}`).join(", ")}${type}${extra}${floor}`);
  }
  if (effect.kind === "extra_action") lines.push("One more action this turn");
  if (effect.count) lines.push(`Makes unarmed strikes: ${Object.entries(effect.count).sort((a, b) => Number(a[0]) - Number(b[0])).map(([level, n]) => `${n} from level ${level}`).join(", ")}`);
  if (effect.area) lines.push(`Area: ${effect.area}`);
  return lines;
}

/** Groups in a fixed reading order; a feature with no mechanics has none. */
export function summarizeMechanics(mechanics: FeatureMechanics, spellNames?: ReadonlyMap<string, string>): SummaryGroup[] {
  const groups: SummaryGroup[] = [];
  if (mechanics.activation) groups.push({ heading: "Takes", lines: [ACTIVATION_LABELS[mechanics.activation]] });
  if (mechanics.spends) groups.push({ heading: "Spends", lines: [`${mechanics.spends.amount} from ${mechanics.spends.key}`] });
  if (mechanics.uses) groups.push({ heading: "Uses", lines: describeUses(mechanics.uses) });
  if (mechanics.scaling) {
    const steps = Object.entries(mechanics.scaling.values).sort((a, b) => Number(a[0]) - Number(b[0]));
    groups.push({ heading: mechanics.scaling.label || "Level table", lines: [...steps.map(([level, value]) => `Level ${level}: ${value}`), ...(mechanics.scaling.use === "unarmed_die" ? ["The die your bare hands deal"] : [])] });
  }
  if (mechanics.toggle) {
    const spends = mechanics.toggle.spends ? `; spends ${mechanics.toggle.spends.amount} ${mechanics.toggle.spends.key}` : "";
    groups.push({ heading: "Toggle", lines: [`${mechanics.toggle.label}, ends on a ${mechanics.toggle.ends_on === "short_rest" ? "short" : "long"} rest${spends}${mechanics.toggle.condition ? `; puts ${mechanics.toggle.condition} on you in a fight` : ""}`] });
  }
  if (mechanics.riders) groups.push({ heading: "Extra damage", lines: mechanics.riders.map(describeRider) });
  if (mechanics.weapon_dice) groups.push({ heading: "Weapon damage dice", lines: mechanics.weapon_dice.map(describeWeaponDice) });
  if (mechanics.actions) {
    groups.push({
      heading: "Lets you",
      lines: mechanics.actions.flatMap((a) => [
        `${a.name} (${ACTIVATION_LABELS[a.activation]})${a.spends ? `, spends ${a.spends.amount} ${a.spends.key}` : ""}`,
        ...(a.effect ? describeEffect(a.effect).map((l) => `${a.name}: ${l}`) : []),
      ]),
    });
  }
  if (mechanics.effect) groups.push({ heading: "Rolls", lines: describeEffect(mechanics.effect) });
  if (mechanics.grants) {
    const lines: string[] = [];
    if (mechanics.grants.skills) lines.push(`Skills: ${mechanics.grants.skills.map((s) => s.replace(/_/g, " ")).join(", ")}`);
    if (mechanics.grants.tools) lines.push(`Tools: ${mechanics.grants.tools.join(", ")}`);
    if (mechanics.grants.languages) lines.push(`Languages: ${mechanics.grants.languages.join(", ")}`);
    if (lines.length > 0) groups.push({ heading: "Proficiency", lines });
    if (mechanics.grants.spells?.length) {
      groups.push({
        heading: "Spells granted",
        lines: mechanics.grants.spells.map((grant) => describeSpellGrant(grant, spellNames?.get(grant.spell_id) ?? grant.spell_id)),
      });
    }
  }
  if (mechanics.passive) {
    groups.push({ heading: "Always in effect", lines: mechanics.passive.map(describePassive) });
  }
  if (mechanics.choices) groups.push({ heading: "Choices", lines: mechanics.choices.map(describeChoice) });
  if (mechanics.replaces) groups.push({ heading: "Replaces", lines: [mechanics.replaces] });
  return groups;
}

/** The prerequisite conditions of a feat, one per line. */
export function describePrerequisites(pre: FeatPrerequisites | null): string[] {
  if (!pre) return [];
  const lines: string[] = [];
  if (pre.level) lines.push(`Character level ${pre.level} or higher`);
  if (pre.abilities) {
    const options = Object.entries(pre.abilities.any_of).map(([key, score]) => `${ability(key)} ${score}`);
    lines.push(`${options.join(" or ")} or higher`);
  }
  if (pre.spellcasting) lines.push("Can cast at least one spell");
  if (pre.armor) lines.push(pre.armor === "shield" ? "Trained with shields" : `Trained with ${pre.armor} armor`);
  if (pre.fighting_style_feature) lines.push("Has the Fighting Style feature");
  return lines;
}

export function describeAbilityIncrease(inc: FeatAbilityIncrease | null): string | null {
  if (!inc) return null;
  const names = inc.abilities.map(ability).join(", ");
  const how = inc.split ? `+${inc.amount} to one, or +1 to two of` : `+${inc.amount} to one of`;
  return `${how} ${names} (maximum ${inc.max})`;
}
