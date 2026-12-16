// What the Spell level advisor's Apply writes into the open spell form (#1449 round 5). It used to live in the editor
// (`applyAdvisor` in SpellDetail); the card hands the editor its inputs and the level, and this says which fields change.
// Pure: the editor assigns what comes back. A field left out (undefined) is left as the form has it.

import { parseDamageExpression, type DamageRoll } from "@/systems/dnd5e/dice/damageExpression";
import type { SpellSchool } from "@/types/spell.types";
import type { AdvisorInputs } from "./spellAdvisor";

/** What the open spell form tells the card when it opens (read once). */
export interface SpellLevelContext {
  school: SpellSchool;
  fields: Partial<AdvisorInputs>;
}
/** What Apply hands back to the form: the answer's inputs, the level it lands on and the school asked about. */
export interface SpellLevelResult {
  level: number;
  school: SpellSchool;
  inputs: AdvisorInputs;
}

/** The level an estimate lands on: the middle of its range, kept to the levels a spell can have. */
export function advisorLevelOf(range: { suggestedMin: number; suggestedMax: number }): number {
  const mid = range.suggestedMin + Math.floor((range.suggestedMax - range.suggestedMin) / 2);
  return Math.max(0, Math.min(9, mid));
}

export interface AdvisorFormWrites {
  damageRolls?: DamageRoll[];
  healingDice: string | undefined;
  aoeShape: string;
  aoeSize: string;
  attackType: string;
  saveAttribute?: string;
  saveEffect: string;
  concentration: boolean;
  ritual: boolean;
}

export function advisorFormWrites(inputs: AdvisorInputs, current: { aoeShape: string; aoeSize: string }): AdvisorFormWrites {
  let damageRolls: DamageRoll[] | undefined;
  let healingDice: string | undefined;
  if (inputs.effectType === "damage") {
    if (inputs.damageDice) damageRolls = parseDamageExpression(inputs.damageDice);
    healingDice = "";
  } else if (inputs.effectType === "healing") {
    healingDice = inputs.damageDice;
    damageRolls = [];
  } else {
    damageRolls = [];
    healingDice = "";
  }

  // Targeting becomes an area's shape and size hint, only for the area modes; the form's own shape and size win.
  let aoeShape = "";
  let aoeSize = "";
  if (inputs.targetingMode === "aoe_small") {
    aoeShape = current.aoeShape || "cone";
    aoeSize = current.aoeSize;
  } else if (inputs.targetingMode === "aoe_medium") {
    aoeShape = current.aoeShape || "sphere";
    aoeSize = current.aoeSize || "20-foot radius";
  } else if (inputs.targetingMode === "aoe_large") {
    aoeShape = current.aoeShape || "sphere";
    aoeSize = current.aoeSize || "30-foot radius";
  }

  const base = { damageRolls, healingDice, aoeShape, aoeSize, concentration: inputs.requiresConcentration, ritual: inputs.isRitual };
  switch (inputs.saveType) {
    case "automatic": return { ...base, attackType: "automatic", saveAttribute: "", saveEffect: "" };
    case "attack_roll": return { ...base, attackType: "ranged_spell", saveAttribute: "", saveEffect: "" };
    case "save_negates": return { ...base, attackType: "save", saveEffect: "negates" };
    case "save_for_half": return { ...base, attackType: "save", saveEffect: "half" };
  }
}
