/**
 * What the item generator is told about armour and magic, and what is kept of the answer (#911 wave 5b).
 *
 * The stored `item` system prompt used to ask for an `armor_class` string; the rules read data now, so the model writes
 * `armor` (the mundane piece) and `effects` (what the item does while held), and this file is both halves: the text
 * appended to the stored prompt by `generate-entity-text`, and `vetGeneratedItemRules`, which runs on the server and
 * again where the client builds the row. An effect that does not parse, or is outside the small subset an item may be
 * generated with, is dropped with a reason (logged by the server); the item itself is never failed for it.
 * Edge-importable: relative `.ts` imports only.
 */
import { parsePassive } from "../rules/features/parsePassive.ts";
import { parseItemArmor, parseItemMechanics } from "../rules/items/itemRules.ts";
import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";
import type { ItemArmor, WeaponMagic } from "../types/itemRules.types.ts";

/** The passive kinds a generated item may carry. The rest of the engine's vocabulary is for features and hand authoring. */
export const GENERATED_ITEM_EFFECT_KINDS = ["ac_bonus", "d20_bonus", "d20_mode", "defense", "condition_immunity", "sense", "speed"] as const;
const ALLOWED_KINDS: readonly string[] = GENERATED_ITEM_EFFECT_KINDS;
/** The only `when` keys a generated item's effect may use: held (the default), and attuned. */
const ALLOWED_WHEN_KEYS: readonly string[] = ["attuned", "equipped"];

export const ITEM_RULES_PROMPT = `

Armour and magic are returned as data, never as prose. This replaces any "armor_class" field: do NOT return "armor_class".
- "armor": null for anything that is not armour or a shield. For body armour: { "kind": "body", "category": "light"|"medium"|"heavy", "base": number, "dex": "full"|"none"|number, "strength": number (optional, only when the armour asks for a Strength score), "stealth_disadvantage": true (optional, only when it gives disadvantage on Stealth) }. "base" is the AC before Dexterity: leather 11, studded leather 12, chain shirt 13, breastplate 14, half plate 15, chain mail 16, splint 17, plate 18. "dex" is "full" for light armour, "none" for heavy armour, and the cap (2) for medium armour. For a shield: { "kind": "shield", "bonus": 2 }. A magic bonus (+1 armour) is NEVER in "armor": it is an effect.
- "effects": a list of what the item does while the bearer holds it, or [] when it does nothing mechanical. Every effect is one of these kinds and nothing else:
  - { "kind": "ac_bonus", "add": [{ "kind": "flat", "value": 1 }] }  (+1 armour, Ring of Protection, Cloak of Protection)
  - { "kind": "d20_bonus", "test": { "roll": "save" }, "add": [{ "kind": "flat", "value": 1 }] }  ("roll" is any, attack, check, save, initiative, death_save or concentration; a save or a check may name "abilities": ["wis"])
  - { "kind": "d20_mode", "test": { "roll": "check", "skills": ["stealth"] }, "mode": "advantage"|"disadvantage" }
  - { "kind": "defense", "level": "resistance"|"immunity"|"vulnerability", "damage_types": ["fire"] }  ("damage_types" are acid, bludgeoning, cold, fire, force, lightning, necrotic, piercing, poison, psychic, radiant, slashing, thunder, or ["all"] alone for every type, with "except": ["psychic"] naming types it leaves out. "unless": ["magical"] (or "silvered", "adamantine") means the defense does not count against damage of that kind: resistance to bludgeoning, piercing and slashing from nonmagical attacks is { "kind": "defense", "level": "resistance", "damage_types": ["bludgeoning","piercing","slashing"], "unless": ["magical"] })
  - { "kind": "condition_immunity", "conditions": ["Frightened"] }  (names exactly as the rules spell them: Blinded, Charmed, Deafened, Exhaustion, Frightened, Grappled, Incapacitated, Invisible, Paralyzed, Petrified, Poisoned, Prone, Restrained, Stunned, Unconscious)
  - { "kind": "sense", "sense": "darkvision"|"blindsight"|"tremorsense"|"truesight", "feet": 60 }
  - { "kind": "speed", "mode": "walk"|"fly"|"swim"|"climb"|"burrow"|"all", "op": "add"|"multiply"|"cap"|"as_walk", "value": [{ "kind": "flat", "value": 10 }] } ("as_walk" takes an empty value list: a flying speed equal to the walking speed)
  Add "when": { "attuned": true } to an effect that works only while the bearer is attuned to the item. Leave out anything you cannot express in these shapes; it stays in "game_benefits" as prose and is not lost.
- "weapon": null, or for a weapon or ammunition with its own magic: { "attack": 1, "damage": 1 (whole numbers, a +1 weapon has both), "magical": true (its damage counts as magical), "crit_from": 19 (a critical hit on 19 or 20), "extra": [{ "label": "Flames", "dice": "2d6", "type": "fire" (omit for the weapon's own type), "against": ["dragon"] (lower-case creature types, omit for any), "not_against": ["construct"] (types it does not work on), "on": "natural_20" (only on a natural 20), "choice": true (the wielder switches it on, as a Flame Tongue's command word) }] }. Leave out every key the weapon does not have. Its bonus is NEVER an effect.`;

export interface VettedItemRules {
  armor: ItemArmor | null;
  effects: PassiveEffect[];
  /** A weapon's or ammunition's own magic, null when none was given or it did not parse. */
  weapon: WeaponMagic | null;
  /** One line per thing dropped, for the server log. Empty when everything was kept. */
  dropped: string[];
}

function vetEffect(raw: unknown, index: number, dropped: string[]): PassiveEffect | null {
  const label = `effects[${index}]`;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    dropped.push(`${label}: expected an object`);
    return null;
  }
  const effect = raw as Record<string, unknown>;
  if (typeof effect.kind !== "string" || !ALLOWED_KINDS.includes(effect.kind)) {
    dropped.push(`${label}: kind '${String(effect.kind)}' is not one an item may be generated with`);
    return null;
  }
  if (effect.side !== undefined) {
    dropped.push(`${label}: side is not allowed on a generated item`);
    return null;
  }
  if (effect.when !== undefined) {
    const when = effect.when;
    const keys = typeof when === "object" && when !== null && !Array.isArray(when) ? Object.keys(when) : null;
    if (keys === null || keys.some((key) => !ALLOWED_WHEN_KEYS.includes(key))) {
      dropped.push(`${label}: when may only say attuned or equipped`);
      return null;
    }
  }
  const errors: string[] = [];
  const parsed = parsePassive([effect], errors);
  if (parsed === null) {
    dropped.push(`${label}: ${errors.join("; ") || "unreadable"}`);
    return null;
  }
  return parsed[0] ?? null;
}

/** The `armor` and `effects` of a model's answer, each kept only if it parses; what was dropped is said in `dropped`. */
export function vetGeneratedItemRules(answer: { armor?: unknown; effects?: unknown; weapon?: unknown }): VettedItemRules {
  const dropped: string[] = [];
  let armor: ItemArmor | null = null;
  if (answer.armor !== undefined && answer.armor !== null) {
    const parsed = parseItemArmor(answer.armor);
    if (parsed.value === null) dropped.push(`armor: ${parsed.errors.join("; ")}`);
    armor = parsed.value;
  }
  const effects: PassiveEffect[] = [];
  if (answer.effects !== undefined && answer.effects !== null) {
    if (!Array.isArray(answer.effects)) {
      dropped.push("effects: expected a list");
    } else {
      answer.effects.forEach((raw, i) => {
        const kept = vetEffect(raw, i, dropped);
        if (kept) effects.push(kept);
      });
    }
  }
  let weapon: WeaponMagic | null = null;
  if (answer.weapon !== undefined && answer.weapon !== null) {
    const parsed = parseItemMechanics({ weapon: answer.weapon });
    if (parsed.errors.length > 0) dropped.push(`weapon: ${parsed.errors.join("; ")}`);
    else weapon = parsed.value.weapon === undefined ? null : parsed.value.weapon;
  }
  return { armor, effects, weapon, dropped };
}
