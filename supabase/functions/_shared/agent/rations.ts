// Food eaten by the table, not by the narrator (#1222, story 8): when the days that passed were days on the road and
// the campaign counts food (the optional rule "Rations on the Road"), the played character eats a ration a day, from
// their own pack first and then the party stash, and a day with nothing costs hunger by the edition, exactly as Set
// out does in the app (`src/composables/locations/useSetOut.ts`). The decision is `planProvisions`, the app's own;
// this only reads what is carried and says what to write and what to tell. Pure: no I/O.

import { isRationRow, planProvisions, takeFromRows } from "../../../../src/lib/travel/provisions.ts";
import { abilityMod } from "../../../../src/rules/abilityScore.ts";
import { getExhaustionLevel, setExhaustionLevel } from "../../../../src/rules/conditions.ts";
import type { PartyInventoryItem } from "../../../../src/types/inventory.types.ts";
import type { AppliedCondition } from "../../../../src/types/condition.types.ts";
import type { RulesetKey } from "../../../../src/types/ruleset.types.ts";

/** A row of `party_inventory` as the meal needs it. `carried_by` null is the party stash. */
export interface PackRow {
  id: string;
  quantity: number;
  quality: PartyInventoryItem["quality"];
  item_id: string | null;
  library_item_id: string | null;
  carried_by: string | null;
}

export interface Eater {
  id: string;
  name: string;
  /** The Constitution score stored on the sheet. */
  con: number;
  ruleset: RulesetKey;
  conditions: readonly AppliedCondition[];
  daysWithoutFood: number;
}

export interface MealPlan {
  /** The rows to write: the quantity left of each, 0 meaning the row goes. */
  rows: { id: string; newQuantity: number }[];
  /** What the character's sheet becomes; null when nothing about it changes. */
  member: { conditions: AppliedCondition[]; days_without_food: number } | null;
  fromOwn: number;
  fromStash: number;
  hungryDays: number;
  exhaustionGained: number;
}

/** The column holds 0 to 365 (`party_members.days_without_food`). */
const MAX_RUN = 365;

export function planMeals(input: { days: number; eater: Eater; rows: readonly PackRow[]; rationIds: ReadonlySet<string> }): MealPlan {
  const { eater, rationIds } = input;
  const own = input.rows.filter((r) => r.carried_by === eater.id && isRationRow(r, rationIds));
  const stash = input.rows.filter((r) => r.carried_by === null && isRationRow(r, rationIds));
  const count = (rows: readonly PackRow[]): number => rows.reduce((sum, r) => sum + r.quantity, 0);
  const plan = planProvisions({
    days: input.days,
    travellers: [{ id: eater.id, carried: count(own), daysWithoutFood: eater.daysWithoutFood, exhaustion: getExhaustionLevel(eater.conditions), conModifier: abilityMod(eater.con), ruleset: eater.ruleset }],
    stash: count(stash),
    // Nobody forages at the table: the narrator tells what the land gave, and the pack is what is counted.
    forage: null,
    roll: () => {
      throw new Error("the table rolls no dice for a meal");
    },
  });
  const [ate] = plan.travellers;
  const rows = [...takeFromRows(own, ate.fromOwn, rationIds), ...takeFromRows(stash, ate.fromStash, rationIds)];
  const run = Math.min(MAX_RUN, ate.daysWithoutFood);
  const changes = run !== eater.daysWithoutFood || ate.exhaustionGained > 0;
  return {
    rows,
    member: changes
      ? { days_without_food: run, conditions: ate.exhaustionGained > 0 ? setExhaustionLevel(eater.conditions, getExhaustionLevel(eater.conditions) + ate.exhaustionGained) : [...eater.conditions] }
      : null,
    fromOwn: ate.fromOwn,
    fromStash: ate.fromStash,
    hungryDays: ate.hungryDays,
    exhaustionGained: ate.exhaustionGained,
  };
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The one line the player reads of it: what was eaten and from where, and any hunger. Empty when nothing was eaten or missed. */
export function mealsLine(name: string, plan: MealPlan): string | null {
  const parts: string[] = [];
  if (plan.fromOwn > 0) parts.push(`${plural(plan.fromOwn, "ration", "rations")} from their pack`);
  if (plan.fromStash > 0) parts.push(`${plural(plan.fromStash, "ration", "rations")} from the party stash`);
  const eaten = parts.length === 0 ? null : `${name} eats ${parts.join(" and ")}.`;
  const hunger = plan.hungryDays === 0
    ? null
    : `${eaten === null ? `${name} goes` : "They go"} without food for ${plural(plan.hungryDays, "day", "days")}${plan.exhaustionGained > 0 ? `: ${plural(plan.exhaustionGained, "level", "levels")} of Exhaustion` : ", not yet costing anything"}.`;
  const line = [eaten, hunger].filter((p): p is string => p !== null).join(" ");
  return line === "" ? null : line;
}
