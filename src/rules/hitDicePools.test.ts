import { describe, expect, it } from "vitest";
import { hitDicePools, longRestHitDice } from "./hitDicePools";

const row = (id: string, class_name: string, levels: number, hit_dice_used: number) =>
  ({ id, class_name, levels, hit_dice_used, class_definition_id: `def-${class_name}`, class_definition_kind: "system" as const });
const dieOf = (r: { class_name: string }) => ({ Fighter: 10, Wizard: 6 })[r.class_name as "Fighter" | "Wizard"] ?? null;

describe("hitDicePools", () => {
  // Bug caught: one count for the whole character rolled the first class's die for every die spent.
  it("keeps each class row's own die and dice left", () => {
    const out = hitDicePools([row("a", "Fighter", 3, 1), row("b", "Wizard", 3, 0)], dieOf);
    expect(out.pools).toEqual([
      { rowId: "a", className: "Fighter", die: 10, total: 3, left: 2 },
      { rowId: "b", className: "Wizard", die: 6, total: 3, left: 3 },
    ]);
    expect(out).toMatchObject({ total: 6, left: 5 });
  });

  // Bug caught: a count spent before a level was taken back read "-1 / 2".
  it("reads none left, never negative, when more is used than the levels", () => {
    expect(hitDicePools([row("a", "Fighter", 2, 5)], dieOf).pools[0].left).toBe(0);
  });

  // Bug caught: a class whose definition has not loaded was given a guessed die.
  it("has no die for a row whose definition is not loaded, but still counts its dice", () => {
    const out = hitDicePools([row("a", "Homebrewer", 2, 0)], dieOf);
    expect(out.pools[0]).toMatchObject({ die: null, left: 2 });
    expect(out.total).toBe(2);
  });
});

describe("longRestHitDice", () => {
  // PHB 2014 "Long Rest": regain spent Hit Dice, up to half your total (minimum 1).
  it("2014 gives back half the total, at least one", () => {
    expect(longRestHitDice("2014", { total: 8, left: 0 })).toBe(4);
    expect(longRestHitDice("2014", { total: 1, left: 0 })).toBe(1);
  });

  // Bug caught: a rested character was told it regains a die it has not spent.
  it("2014 never gives back more than was spent, and none when none was", () => {
    expect(longRestHitDice("2014", { total: 8, left: 6 })).toBe(2);
    expect(longRestHitDice("2014", { total: 8, left: 8 })).toBe(0);
  });

  // PHB 2024 "Long Rest": you regain all spent Hit Dice. Bug caught: the dialog gave half in both editions.
  it("2024 gives back every spent die", () => {
    expect(longRestHitDice("2024", { total: 8, left: 1 })).toBe(7);
  });
});
