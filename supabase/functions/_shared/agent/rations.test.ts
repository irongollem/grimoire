import { describe, expect, it } from "vitest";
import { getExhaustionLevel } from "../../../../src/rules/conditions.ts";
import { mealsLine, planMeals, type Eater, type PackRow } from "./rations.ts";

const ME = "pm-1";
const RATION = "srd_rations";
const ids = new Set([RATION]);
const eater = (over: Partial<Eater> = {}): Eater => ({ id: ME, name: "Brannor", con: 10, ruleset: "2014", conditions: [], daysWithoutFood: 0, ...over });
const row = (id: string, quantity: number, carried_by: string | null, over: Partial<PackRow> = {}): PackRow => ({ id, quantity, quality: "standard", item_id: null, library_item_id: RATION, carried_by, ...over });

describe("planMeals", () => {
  // Bug caught: the stash emptied for a traveller whose own pack had food, so the party's stores paid for a meal the pack covers.
  it("the pack is eaten before the stash", () => {
    const plan = planMeals({ days: 3, eater: eater(), rows: [row("own", 5, ME), row("stash", 9, null)], rationIds: ids });
    expect(plan.rows).toEqual([{ id: "own", newQuantity: 2 }]);
    expect(plan.fromOwn).toBe(3);
    expect(plan.fromStash).toBe(0);
  });

  it("goes on to the stash when the pack runs out, and removes a row eaten to nothing", () => {
    const plan = planMeals({ days: 4, eater: eater(), rows: [row("own", 1, ME), row("stash", 5, null)], rationIds: ids });
    expect(plan.rows).toEqual([{ id: "own", newQuantity: 0 }, { id: "stash", newQuantity: 2 }]);
  });

  // Bug caught: another traveller's pack eaten from, because every row of the campaign was taken for the stash.
  it("never eats from someone else's pack", () => {
    const plan = planMeals({ days: 2, eater: eater(), rows: [row("theirs", 9, "pm-2")], rationIds: ids });
    expect(plan.rows).toEqual([]);
    expect(plan.hungryDays).toBe(2);
  });

  // Bug caught: "Rations" typed as free text (or a thing named like one) counted as food.
  it("a ration row is never recognised by its name", () => {
    const plan = planMeals({ days: 1, eater: eater(), rows: [row("free", 5, ME, { library_item_id: null }), row("other", 5, ME, { library_item_id: "srd_rope" }), row("ruined", 5, ME, { quality: "ruined" })], rationIds: ids });
    expect(plan.rows).toEqual([]);
    expect(plan.hungryDays).toBe(1);
  });

  // 2014: 3 + Con modifier days free (Con 10: 3), then a level a day. Bug caught: hunger costing from the first empty day,
  // or never; and the run not carried on from the days already hungry.
  it("hunger past the allowance costs Exhaustion by edition, counting the run already begun", () => {
    const four = planMeals({ days: 5, eater: eater(), rows: [], rationIds: ids });
    expect(four.hungryDays).toBe(5);
    expect(four.exhaustionGained).toBe(2);
    expect(four.member?.days_without_food).toBe(5);
    expect(getExhaustionLevel(four.member?.conditions ?? [])).toBe(2);
    // 2024: four days are free, whatever the Constitution.
    expect(planMeals({ days: 4, eater: eater({ ruleset: "2024" }), rows: [], rationIds: ids }).exhaustionGained).toBe(0);
    expect(planMeals({ days: 5, eater: eater({ ruleset: "2024" }), rows: [], rationIds: ids }).exhaustionGained).toBe(1);
    // A run of 3 already begun: the first new empty day is the fourth.
    expect(planMeals({ days: 1, eater: eater({ daysWithoutFood: 3 }), rows: [], rationIds: ids }).exhaustionGained).toBe(1);
  });

  // Bug caught: a day eaten leaving the run standing, so one good meal never forgave a week of hunger.
  it("a day eaten resets the run, and a character with nothing to change is not written", () => {
    const fed = planMeals({ days: 1, eater: eater({ daysWithoutFood: 4 }), rows: [row("own", 1, ME)], rationIds: ids });
    expect(fed.member?.days_without_food).toBe(0);
    expect(planMeals({ days: 1, eater: eater(), rows: [row("own", 1, ME)], rationIds: ids }).member).toBeNull();
  });
});

describe("mealsLine", () => {
  it("says what was eaten and where it came from", () => {
    const plan = planMeals({ days: 4, eater: eater(), rows: [row("own", 1, ME), row("stash", 5, null)], rationIds: ids });
    expect(mealsLine("Brannor", plan)).toBe("Brannor eats 1 ration from their pack and 3 rations from the party stash.");
  });

  it("says the hunger and its price", () => {
    const plan = planMeals({ days: 5, eater: eater(), rows: [row("own", 2, ME)], rationIds: ids });
    expect(mealsLine("Brannor", plan)).toBe("Brannor eats 2 rations from their pack. They go without food for 3 days, not yet costing anything.");
    const worse = planMeals({ days: 5, eater: eater({ daysWithoutFood: 2 }), rows: [], rationIds: ids });
    expect(mealsLine("Brannor", worse)).toBe("Brannor goes without food for 5 days: 4 levels of Exhaustion.");
  });
});
