// Leaf-level check for an item's `armor` and `mechanics` written over MCP (#911 wave 5b).
//
// An item wears and works from these two fields and nothing else: the armour class text is gone, so an agent that sends
// the old `armor_class` string is refused by name (the registry has no such field) and one that sends a key or value the
// app does not know is refused here, with the sentence the agent can act on. Strict by design: an item that wears as
// something other than what was written would give a wrong AC with nothing to say so, which is what `parseItemArmor`
// and `parseItemMechanics` refuse. The parsers are strict (no unknown key survives), so the checked value is the stored one.

import { parseItemArmor, parseItemBases, parseItemMechanics, parseItemRecharge } from "../../../../src/rules/items/itemRules.ts";

const FIRST_PROBLEMS = 3;

function sentence(errors: string[]): string {
  const shown = errors.slice(0, FIRST_PROBLEMS).join("; ");
  return errors.length > FIRST_PROBLEMS ? `${shown}; and ${errors.length - FIRST_PROBLEMS} more.` : `${shown}.`;
}

export const ITEM_ARMOR_SHAPE = '{kind:"body",category:"light|medium|heavy",base#,dex:"full|none|#",strength#?,stealth_disadvantage:true?} or {kind:"shield",bonus#}';
export const ITEM_MECHANICS_SHAPE = '{passive:[effect,…]?,weapon:{attack#?,damage#?,magical:true?,crit_from#?,extra:[{label,dice,type?,against:[kind]?,not_against:[kind]?,on:"natural_20"?,choice:true?}]?}?,armor:{no_stealth_disadvantage:true?,no_strength:true?,dex#?}?,spells:[{spell_id,cost#,level#?,upcast:true?}]?}';

export const ITEM_RECHARGE_SHAPE = '{when:"dawn|dusk|short_rest|long_rest",regain:"all"|"3"|"1d6+1",destroy_on_last:true?}';

export const ITEM_RECHARGE_DESCRIPTION =
  'When the item\'s spent charges come back, as data (#1403): {"when":"dawn","regain":"1d6+1"}. "when" is dawn, dusk, short_rest or long_rest (dawn and dusk come back on a long rest); "regain" is "all", a whole number ("3") or dice ("1d6+1"); "destroy_on_last":true when expending the last charge can destroy the item. Leave it out for charges that never return. The maximum is `charges`.';

export const ITEM_BASES_SHAPE = '{name:"…{base}…"?,items:[{item:"library item id",image_url?,focal_point:{x#,y#}?}]}';

export const ITEM_BASES_DESCRIPTION =
  'The library items this entry comes on, for ONE item that is held on any of several bases (a Flame Tongue on a longsword, a greatsword, a scimitar) instead of one row per base: {"items":[{"item":"srd_longsword"},{"item":"srd_greatsword","image_url":"https://…"}]}. Each "item" is the id of a mundane library item of the same kind (weapon, armor, shield or ammunition), never another entry with bases, listed at most once; the name an item is held under is "<name> (<base>)", or "name":"{base} of Wounding" with {base} where the base\'s name goes. An entry with bases has NO damage_rolls, armor, properties or weight of its own (the base held gives them), so leave those out; a character holding it picks one of the listed bases. Ids that are not library items are refused when it is saved. On update it REPLACES the whole object; taking the bases away again is done in the Vault, not here.';

export const ITEM_ARMOR_DESCRIPTION =
  'The mundane armour or shield the item is, as data, never text. Body armour: {"kind":"body","category":"light"|"medium"|"heavy","base":14,"dex":"full"|"none"|2} where base is the AC before Dexterity and dex is "full" (light), "none" (heavy) or the cap (medium: 2); optional "strength" (the Strength score it asks for) and "stealth_disadvantage": true. A shield: {"kind":"shield","bonus":2}. A magic bonus (+1) is NOT part of armor: it is an ac_bonus effect in `mechanics`. Unknown keys are refused. Leave it out for an item that is not armour.';

export const ITEM_MECHANICS_DESCRIPTION =
  'What the item does while held, as {"passive":[effects]} in the rule engine\'s vocabulary, for example +1 armour: {"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}]}]}. Effect kinds include ac_bonus, d20_bonus, d20_mode, defense, condition_immunity, sense, speed (each with "kind" plus its own keys; a defense takes "damage_types" of acid, bludgeoning, cold, fire, force, lightning, necrotic, piercing, poison, psychic, radiant, slashing, thunder or ["all"], an optional "except" with "all", and an optional "unless" of magical, silvered or adamantine, so nonmagical resistance is {"kind":"defense","level":"resistance","damage_types":["bludgeoning","piercing","slashing"],"unless":["magical"]}; condition_immunity names SRD conditions such as "Poisoned"); add "when":{"attuned":true} for an effect that needs attunement. Unknown keys, kinds and values are refused. The magic of a weapon or of ammunition itself is "weapon", never a passive effect, and applies only to attacks made with that item: {"weapon":{"attack":1,"damage":1,"magical":true}} is a +1 weapon (whole numbers -10 to 10; "magical" means its damage counts as magical against resistance to nonmagical attacks; "crit_from":19 is a critical hit on 19 or 20). "extra" lists extra damage: {"label":"Flames","dice":"2d6","type":"fire"} (a number such as "14" is never doubled; leave "type" out for the weapon\'s own; "against":["dragon"] limits it to those creature types, in lower case, and "not_against":["construct"] leaves those out; "on":"natural_20" only when the d20 shows 20; "choice":true when the wielder switches it on, never added by itself). "armor" is what an entry with `bases` does to the armour it is made from: {"armor":{"no_stealth_disadvantage":true,"no_strength":true}} is mithral, and "dex":1 lets one more point of Dexterity through. "spells" are the spells the item casts by spending charges: {"spells":[{"spell_id":"srd_srd_fireball","cost":1,"level":3}]}, a spell id from `search`/`list` of type spell, the charges one casting spends, and the level it is cast at where the item names one; "upcast":true when each extra charge raises the spell\'s level by one (a Wand of Fireballs). On update it REPLACES the whole object.';

export function itemArmorProblem(value: object): string | null {
  const parsed = parseItemArmor(value);
  return parsed.value === null ? sentence(parsed.errors) : null;
}

export function itemMechanicsProblem(value: object): string | null {
  const parsed = parseItemMechanics(value);
  return parsed.errors.length > 0 ? sentence(parsed.errors) : null;
}

export function itemRechargeShapeProblem(value: object): string | null {
  return parseItemRecharge(value) === null ? "A recharge is {\"when\":\"dawn|dusk|short_rest|long_rest\",\"regain\":\"all\"|a whole number|dice like \"1d6+1\"}." : null;
}

export function itemBasesProblem(value: object): string | null {
  const parsed = parseItemBases(value);
  return parsed.value === null ? sentence(parsed.errors) : null;
}
