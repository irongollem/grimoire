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
/**
 * What Apply hands back to the form: the answer's inputs and the level it lands on. `changed` names the inputs the DM
 * changed on the card since it last read the form (`"school"` for the school): the form keeps every field the card did
 * not change, so what the DM edited in the form meanwhile is never written over with a stale copy.
 */
export interface SpellLevelResult {
  level: number;
  school: SpellSchool;
  inputs: AdvisorInputs;
  changed: ReadonlyArray<keyof AdvisorInputs | "school">;
}

/** The level an estimate lands on: the middle of its range, kept to the levels a spell can have. */
export function advisorLevelOf(range: { suggestedMin: number; suggestedMax: number }): number {
  const mid = range.suggestedMin + Math.floor((range.suggestedMax - range.suggestedMin) / 2);
  return Math.max(0, Math.min(9, mid));
}

/** What a changed card writes into the form; a field left out is left as the form has it. */
export interface AdvisorFormWrites {
  damageRolls?: DamageRoll[];
  healingDice?: string;
  aoeShape?: string;
  aoeSize?: string;
  attackType?: string;
  saveAttribute?: string;
  saveEffect?: string;
  concentration?: boolean;
  ritual?: boolean;
}

export function advisorFormWrites(inputs: AdvisorInputs, current: { aoeShape: string; aoeSize: string }, changed: SpellLevelResult["changed"]): AdvisorFormWrites {
  const did = (...keys: Array<keyof AdvisorInputs>) => keys.some((k) => changed.includes(k));
  const writes: AdvisorFormWrites = {};

  if (did("effectType", "damageDice")) {
    if (inputs.effectType === "damage") {
      if (inputs.damageDice) writes.damageRolls = parseDamageExpression(inputs.damageDice);
      writes.healingDice = "";
    } else if (inputs.effectType === "healing") {
      writes.healingDice = inputs.damageDice;
      writes.damageRolls = [];
    } else {
      writes.damageRolls = [];
      writes.healingDice = "";
    }
  }

  // Targeting becomes an area's shape and size hint, only for the area modes; the form's own shape and size win.
  if (did("targetingMode")) {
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
    writes.aoeShape = aoeShape;
    writes.aoeSize = aoeSize;
  }

  if (did("requiresConcentration")) writes.concentration = inputs.requiresConcentration;
  if (did("isRitual")) writes.ritual = inputs.isRitual;

  if (did("saveType")) {
    switch (inputs.saveType) {
      case "automatic": return { ...writes, attackType: "automatic", saveAttribute: "", saveEffect: "" };
      case "attack_roll": return { ...writes, attackType: "ranged_spell", saveAttribute: "", saveEffect: "" };
      case "save_negates": return { ...writes, attackType: "save", saveEffect: "negates" };
      case "save_for_half": return { ...writes, attackType: "save", saveEffect: "half" };
    }
  }
  return writes;
}
