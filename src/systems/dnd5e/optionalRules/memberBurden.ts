import type { SpeciesSize } from "../../../types/species.types.ts";
import type { RulesetKey } from "../../../types/ruleset.types.ts";
import type { PartyInventoryItem } from "../../../types/inventory.types.ts";
import type { Item } from "../../../types/item.types.ts";
import { burdenOfLoad, extradimensionalCheck, itemWeightMap, packSlices, packWeights, type BurdenLevel } from "../../../lib/inventory/pack.ts";
import { inventoryItemWeight } from "../../../rules/inventoryWeight.ts";
import { carryCapacity, carrySizeFactor } from "../../../rules/carryCapacity.ts";
import type { EngineFeature } from "../engine/subject.types.ts";

/** What one character carries, in pounds, from the campaign's inventory rows and the items they name: the pack's own sum (`packWeights`), the one the inventory screen shows. */
export function carriedWeight(rows: PartyInventoryItem[], items: readonly Item[], memberId: string): number {
  const weights = itemWeightMap(items);
  return packWeights(packSlices(rows, memberId), (inv) => inventoryItemWeight(inv, weights), extradimensionalCheck(items)).total;
}

export interface BurdenInput {
  member: { ruleset: RulesetKey; carry_capacity_override?: string | null };
  /** The Strength in effect (`characterScores`: a Belt of Giant Strength counts), which the capacity is worked from. */
  strength: number;
  /** The species' size, and the features that may count the character as larger for carrying (Powerful Build): the capacity the sheet shows. */
  baseSize: SpeciesSize | null | undefined;
  features: readonly EngineFeature[];
}

/**
 * How burdened a character is: `weight` against the capacity its sheet shows (STR x 15, by size, with the DM's override), in the pack's
 * own bands (`burdenOfLoad`: past a third and two thirds of the capacity, which are 5 x and 10 x Strength). The one answer for the sheet,
 * the runner, the AI table and the fight server, so a heavy character is heavy everywhere.
 */
export function burdenOfWeight(weight: number, input: BurdenInput): BurdenLevel {
  const { member } = input;
  const factor = carrySizeFactor(input.baseSize, input.features, member.ruleset);
  const capacity = carryCapacity(input.strength, factor, member.carry_capacity_override);
  return burdenOfLoad(weight, capacity);
}

/** `burdenOfWeight` of what the character carries, from the campaign's inventory rows and the items they name. */
export function memberBurden(input: BurdenInput & { member: { id: string }; rows: PartyInventoryItem[]; items: readonly Item[] }): BurdenLevel {
  return burdenOfWeight(carriedWeight(input.rows, input.items, input.member.id), input);
}
