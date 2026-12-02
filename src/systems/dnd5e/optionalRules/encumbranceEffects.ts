import type { BurdenLevel } from "../../../lib/inventory/pack.ts";
import type { PassiveEffect, Sourced } from "../engine/effects.types.ts";

/**
 * The Encumbrance variant (PHB 2014 ch. 5 "Variant: Encumbrance", the DMG's optional rule), as the engine's own effects (#911 wave 10b):
 * the system's rule in code, never stored per campaign. The campaign's `campaign_rules` row only says whether the table plays with it.
 * Tiny on purpose: `d20Subject` reads it on every d20 question, so it imports nothing but types.
 *
 * - Carrying more than 5 x Strength (a third of the capacity): Speed drops by 10 feet.
 * - More than 10 x Strength (two thirds): Speed drops by 20 feet, and disadvantage on ability checks, attack rolls and saving throws
 *   that use Strength, Dexterity or Constitution. A weapon or unarmed attack is made with Strength or Dexterity; a spell attack is made with
 *   the spellcasting ability and is not hampered. A concentration roll is a Constitution save and an initiative roll a Dexterity check, as
 *   the engine's `D20Roll` already says.
 * - Over the capacity (15 x Strength, doubled for each size above Medium): Speed 0, on top of the above.
 *
 * Characters only: monsters carry no weight in this app.
 */

/** The `campaign_rules` key of the Encumbrance variant, and the id its effects are sourced to. */
export const ENCUMBRANCE_RULE = "encumbrance";
const PHYSICAL = ["str", "dex", "con"] as const;

const LABELS: Record<Exclude<BurdenLevel, "unencumbered">, string> = {
  encumbered: "Encumbered",
  heavily_encumbered: "Heavily encumbered",
  over_encumbered: "Over encumbered",
};

const flat = (value: number) => ({ kind: "flat" as const, value });

const HAMPERED: PassiveEffect[] = [
  { kind: "d20_mode", test: { roll: "check", abilities: [...PHYSICAL] }, mode: "disadvantage" },
  { kind: "d20_mode", test: { roll: "attack", with: "weapon" }, mode: "disadvantage" },
  { kind: "d20_mode", test: { roll: "attack", with: "unarmed" }, mode: "disadvantage" },
  { kind: "d20_mode", test: { roll: "save", abilities: [...PHYSICAL] }, mode: "disadvantage" },
];

/** What a burden does to the character, each effect sourced to the rule under the tier's name ("Heavily encumbered"). Nothing below the first tier. */
export function encumbranceEffects(level: BurdenLevel): Sourced[] {
  if (level === "unencumbered") return [];
  const effects: PassiveEffect[] = [{ kind: "speed", mode: "all", op: "add", value: [flat(level === "encumbered" ? -10 : -20)] }];
  if (level !== "encumbered") effects.push(...HAMPERED);
  if (level === "over_encumbered") effects.push({ kind: "speed", mode: "all", op: "cap", value: [flat(0)] });
  return effects.map((effect) => ({ effect, source: { kind: "optional_rule", id: ENCUMBRANCE_RULE, label: LABELS[level] } }));
}
