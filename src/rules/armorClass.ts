import type { PartyInventoryItem, InventorySlot } from "../types/inventory.types.ts";
import type { Item } from "../types/item.types.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import { levelsSpentOf } from "./levelsSpent.ts";
import { inventoryItemRef } from "../lib/itemRef.ts";
import type { AcPart } from "../systems/dnd5e/engine/compose.ts";
import type { EffectSource, PassiveEffect, Sourced } from "../systems/dnd5e/engine/effects.types.ts";
import { featureEffects } from "../systems/dnd5e/engine/collect.ts";
import { resolveAc } from "../systems/dnd5e/engine/resolve.ts";
import type { EngineCondition, EngineFeature, EngineSubject, Wearing, WornArmor, WornShield } from "../systems/dnd5e/engine/subject.types.ts";
import { abilityMod } from "./abilityScore.ts";
import { effectiveAbilityScores } from "./characterChecks.ts";
import type { AbilityScores } from "../types/multiclass.types.ts";
import type { RuleEffectsRow } from "../types/party.types.ts";
import { ruleExtrasOf } from "./ruleEffects.ts";
import { activeToggles } from "./features/characterFeatures.ts";

// Other folders still import `abilityMod` from here.
export { abilityMod };

/**
 * Armour Class is worked out from the character and their gear, never stored.
 *
 * What counts, in the book's terms:
 *  - Body armour on the paper doll's Body slot sets the base: light is
 *    base + Dex, medium is base + Dex (max +2), heavy is the base alone.
 *  - With no body armour the base is 10 + Dex, or the best calculation the
 *    character's features, conditions and items give (Unarmored Defense, Draconic
 *    Resilience, natural armour, Mage Armor, the Robe of the Archmagi): they are
 *    effects, and the engine (`systems/dnd5e/engine`) puts the number together. A
 *    character uses one calculation, so the highest they qualify for wins.
 *  - A shield counts only in the Off hand slot.
 *  - An item's `mechanics` count while it is equipped (and attuned if it asks):
 *    see `gearEffects`. Nothing here reads an item's text or name.
 *  - Wild Shape is not handled here: the beast's AC replaces all of this, and
 *    callers apply `wildshape_state.beast_ac` before asking.
 */

// ── Gear ─────────────────────────────────────────────────────────────────────

/** One thing a character has on, with the item it resolves to. */
export interface WornGear {
  slot: InventorySlot | null;
  attuned: boolean;
  item: Item;
  /** Whether it is on (the row's location is equipped). An item whose effect says `when.equipped: false` is also here from the pack. */
  equipped: boolean;
  /** Whether the carrier knows what it is: an unidentified item gives its armour (it is seen) and none of its `mechanics`. */
  identified: boolean;
}

/** Whether an item has an effect that works without being equipped (an Ioun stone orbits you rather than being worn). */
function hasFloatingEffect(item: Item): boolean {
  return (item.mechanics.passive ?? []).some((e) => e.when?.equipped === false);
}

/**
 * Non-ruined gear per carrier: what is equipped, and what is carried and works without being equipped. The gear's
 * rules are its `armor` and `mechanics` (data), never its name.
 */
export function wornGearByMember(
  inventory: PartyInventoryItem[],
  items: Item[],
): Record<string, WornGear[]> {
  const itemById = new Map(items.map((i) => [i.id, i]));
  const result: Record<string, WornGear[]> = {};
  for (const inv of inventory) {
    // `inventoryItemRef`, not `item_id`: gear picked from the shared library is
    // referenced by `library_item_id` and never counted otherwise (#956).
    const ref = inventoryItemRef(inv);
    if (!inv.carried_by || !ref || inv.quality === "ruined") continue;
    const item = itemById.get(ref);
    if (!item) continue;
    const equipped = inv.location === "equipped";
    if (!equipped && !hasFloatingEffect(item)) continue;
    (result[inv.carried_by] ??= []).push({ slot: equipped ? inv.slot : null, attuned: inv.is_attuned, item, equipped, identified: inv.is_identified });
  }
  return result;
}

// ── The calculation ──────────────────────────────────────────────────────────

/** What the calculation reads from a character. A `PartyMember` satisfies this. */
export interface AcMember {
  id: string;
  ruleset?: RulesetKey | null;
  level: number;
  /** The levels `level` holds that no class has taken yet: the engine counts the levels spent (`levelsSpentOf`). */
  unspent_levels: number;
  proficiency_bonus: number;
  str: number;
  dex: number;
  con: number;
  int: number;
  wis: number;
  cha: number;
  /** The toggles a feature switches on (`rage_active`) are read from here. */
  class_choices: Record<string, unknown>;
  /** What the custom rules of its table do to it now (`party_members.rule_effects`): a rule's AC bonus counts, as a worn ring's does. */
  rule_effects: readonly RuleEffectsRow[];
}

export type { AcPart };

export interface AcBreakdown {
  total: number;
  /** The lines of the calculation, in order. They sum to the total. */
  parts: AcPart[];
  /** Plain-language reasons the number is not higher, for a player who has not set up their gear. */
  notes: string[];
}

/** The body armour an item wears as, in the engine's structured form, or null when it is not body armour. The one place an item becomes worn armour. */
export function wornArmorOf(item: Item): WornArmor | null {
  const armor = item.armor;
  if (armor === null || armor.kind !== "body") return null;
  return { label: item.name, base: armor.base, dexCap: armor.dex === "full" ? null : armor.dex };
}

/** The shield an item is, in the engine's structured form, or null when it is not a shield. The one place an item becomes a shield. */
export function wornShieldOf(item: Item): WornShield | null {
  const armor = item.armor;
  return armor !== null && armor.kind === "shield" ? { label: item.name, bonus: armor.bonus } : null;
}

/** The gear that counts as body armour: the Body slot's armour item with armour data. */
function bodyGear(gear: readonly WornGear[]): WornGear | undefined {
  return gear.find((g) => g.slot === "body" && g.item.item_type === "armor" && wornArmorOf(g.item));
}

/** The gear that counts as a shield: the Off hand slot's shield item with shield data. */
function shieldGearOf(gear: readonly WornGear[]): WornGear | undefined {
  return gear.find((g) => g.slot === "off_hand" && g.item.item_type === "shield" && wornShieldOf(g.item));
}

/**
 * What the gear says a creature wears, for a d20 question (`D20Creature.wearing`) as for AC: the kind of body armour by its
 * category, the armour and the shield. An `armor_restriction` is applied by the engine on top, for both.
 */
export function wearingOf(gear: readonly WornGear[]): Wearing {
  const body = bodyGear(gear);
  const armor = body === undefined ? null : body.item.armor;
  const shield = shieldGearOf(gear);
  return {
    armor: armor !== null && armor.kind === "body" ? armor.category : "none",
    wornArmor: body === undefined ? null : wornArmorOf(body.item),
    shield: shield === undefined ? null : wornShieldOf(shield.item),
  };
}

/** The effect of an item with the item's own conditions taken off its `when` (they are decided here, before the engine sees it). */
function withoutItemConditions(effect: PassiveEffect): PassiveEffect {
  if (effect.when === undefined) return effect;
  const { equipped: _equipped, attuned: _attuned, ...rest } = effect.when;
  const { when: _when, ...bare } = effect;
  return Object.keys(rest).length === 0 ? (bare as PassiveEffect) : ({ ...bare, when: rest } as PassiveEffect);
}

/**
 * What worn items do, as effects the engine counts like any other source (#911 wave 5b): the item's own `mechanics.passive`
 * the Stealth disadvantage of body armour that has it, and its 10 ft speed penalty below the Strength it asks for. An item effect holds only while the item is equipped unless its
 * `when.equipped` is `false`, and asks for attunement when its `when.attuned` is `true`; both are decided here and taken off
 * the effect, so the engine never meets them. An item the carrier has not identified gives its armour (it is seen) and none
 * of its `mechanics`. The notes are the reasons an item gives nothing yet. Every ask of AC, a save or a check hands the
 * effects it finds here to the engine, so one rule serves them all.
 */
export function gearEffects(gear: readonly WornGear[]): { effects: Sourced[]; notes: string[] } {
  const effects: Sourced[] = [];
  const notes: string[] = [];
  gear.forEach((g, index) => {
    // One source per row of gear, so two worn Rings of Protection are two bonuses, not one counted twice.
    const source: EffectSource = { kind: "item", id: `${g.item.id}#${index}`, label: g.item.name };
    const armor = g.item.armor;
    if (g.slot === "body" && armor !== null && armor.kind === "body" && armor.stealth_disadvantage === true) {
      effects.push({ effect: { kind: "d20_mode", test: { roll: "check", skills: ["stealth"] }, mode: "disadvantage" }, source });
    }
    if (g.slot === "body" && armor !== null && armor.kind === "body" && armor.strength !== undefined) {
      effects.push({ effect: { kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: -10 }], when: { strength_below: armor.strength } }, source });
    }
    if (!g.identified) return;
    let needsAttunement = false;
    for (const effect of g.item.mechanics.passive ?? []) {
      const when = effect.when;
      const needsEquipped = when?.equipped !== false;
      if (needsEquipped && !g.equipped) continue;
      if (when?.attuned !== undefined && when.attuned !== g.attuned) {
        if (when.attuned) needsAttunement = true;
        continue;
      }
      effects.push({ effect: withoutItemConditions(effect), source });
    }
    if (needsAttunement) notes.push(`Attune to ${g.item.name} to use it.`);
  });
  return { effects, notes };
}

/**
 * The six scores a character rolls, fights and wears armour with: the stored ones, raised or set by what they wear (an Amulet of
 * Health, a Belt of Giant Strength) and by the features they hold, then a Wild Shape form's Str, Dex and Con over them (the form wears nothing, so its gear lifts no score). The one
 * path every rules reader takes; only what edits or levels a character (level-up, multiclass prerequisites, the editing forms,
 * the prepared-spell count the server also checks) reads the stored columns. Gear counts only as `gearEffects` lets it (equipped,
 * attuned, identified); an effect gated on a toggle or condition does not apply here, where no such subject is known.
 */
export function characterScores(
  member: (AbilityScores & { ruleset?: RulesetKey | null }) | null | undefined,
  from: { worn?: readonly WornGear[] | undefined; features?: readonly EngineFeature[] | undefined; form?: Pick<AbilityScores, "str" | "dex" | "con"> | null | undefined } = {},
): AbilityScores {
  const form = from.form ?? null;
  // A Wild Shape form wears nothing that counts (as for AC and every d20), so the gear lifts no score while one is worn.
  const effects = [...(from.worn === undefined || form !== null ? [] : gearEffects(from.worn).effects), ...featureEffects(from.features ?? [])];
  return effectiveAbilityScores(member, { active: form !== null, statBlock: form }, effects, undefined, member?.ruleset ?? undefined);
}

/**
 * The AC a roster bakes into a hero's combatant (`RunCombatant.ac`): everything the character carries that cannot be added later (armour,
 * features, a Mage Armor base) but NOT the boons the conditions grant (Shield of Faith's `grants.ac`). `attackedArmorClass` adds those from the
 * combatant's live conditions on top of a printed AC, so a boon baked in here would count twice, and would stay in the AC after the spell ended.
 */
export function rosterArmorClass(
  member: AcMember,
  gear: readonly WornGear[],
  features: readonly EngineFeature[],
  conditions: readonly EngineCondition[],
): number {
  const withoutBoons = conditions.map((c): EngineCondition => ({ name: c.name, ...(c.level === undefined ? {} : { level: c.level }) }));
  return calculateAc(member, gear, features, withoutBoons).total;
}

/**
 * A character's AC and how it is made: the engine's composition over the character's scores, the armour and shield worn, the
 * effects of its features and conditions, and the items it wears. Pure: hand it the member, the gear `wornGearByMember`
 * found for them, the features `grantedFeatures` returned (as `engineFeaturesOf` reads them) and their conditions.
 * Wild Shape is not handled here: the beast's AC replaces all of this, and callers apply `wildshape_state.beast_ac` first.
 */
export function calculateAc(
  member: AcMember,
  gear: readonly WornGear[],
  features: readonly EngineFeature[],
  conditions: readonly EngineCondition[],
): AcBreakdown {
  const notes: string[] = [];

  const scores = characterScores(member, { worn: gear, features });
  const bodyItem = bodyGear(gear);
  const armor = bodyItem ? wornArmorOf(bodyItem.item) : null;
  const bodyArmor = bodyItem?.item.armor ?? null;
  if (!bodyItem && gear.some((g) => g.slot === "body" && g.item.item_type === "armor")) {
    notes.push("Your body armor has no armor class listed, so it adds nothing yet.");
  }
  if (bodyItem && bodyArmor !== null && bodyArmor.kind === "body" && bodyArmor.strength !== undefined && scores.str < bodyArmor.strength) {
    notes.push(`Your strength is below the ${bodyArmor.strength} this armour asks: your speed drops by 10 ft.`);
  }
  const shieldGear = shieldGearOf(gear);
  if (!shieldGear && gear.some((g) => g.slot === "off_hand" && g.item.item_type === "shield")) {
    notes.push("Your shield has no armor class listed, so it adds nothing yet.");
  }
  const strayShield = gear.find((g) => g.item.item_type === "shield" && g.slot !== "off_hand" && g.slot !== null);

  const items = gearEffects(gear);
  const fromRules = ruleExtrasOf(member.rule_effects);
  notes.push(...items.notes);
  const subject: EngineSubject = {
    level: levelsSpentOf(member),
    proficiencyBonus: member.proficiency_bonus,
    abilityScores: scores,
    conditions,
    features,
    extra: fromRules.rules === undefined ? items.effects : [...items.effects, ...fromRules.rules],
    ...(fromRules.trackers === undefined ? {} : { trackers: fromRules.trackers }),
    armor: bodyArmor !== null && bodyArmor.kind === "body" ? bodyArmor.category : "none",
    wornArmor: armor,
    shield: shieldGear ? wornShieldOf(shieldGear.item) : null,
    toggles: [...activeToggles(member.class_choices)],
    speeds: {},
    senses: {},
    size: "medium",
  };
  const resolved = resolveAc(subject, { ruleset: member.ruleset === "2024" ? "2024" : "2014" });

  if (resolved.restricted.armor && armor) notes.push(`Your ${resolved.restricted.armor.source.label}: armour does not count.`);
  if (resolved.restricted.shield && shieldGear) notes.push(`Your ${resolved.restricted.shield.source.label}: a shield does not count.`);
  if (resolved.shieldIgnoredBy) notes.push(`${resolved.shieldIgnoredBy.source.label} does not work while you use a shield.`);
  // Only worth saying when the plain 10 + Dex base is all the character has: an Unarmored Defense, Mage Armor or natural
  // armour is unarmoured on purpose, and putting armour on would lower their AC or switch the feature off.
  if (!armor && resolved.baseEffects === 0) notes.push("Nothing is equipped in your Body slot.");
  if (!shieldGear && strayShield) notes.push("Your shield only counts in the Off hand slot.");

  return { total: resolved.value, parts: resolved.parts, notes };
}

/** The breakdown as one line for a tooltip: "Chain Mail 16, Dexterity +0, Shield +2". */
export function describeAc(breakdown: AcBreakdown): string {
  return breakdown.parts
    .map((p, i) => (i === 0 ? `${p.label} ${p.value}` : `${p.label} ${p.value >= 0 ? "+" : "−"}${Math.abs(p.value)}`))
    .join(", ");
}
