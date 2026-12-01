import { describe, expect, it } from "vitest";
import { formatHitDiceLeft, sheetHitDice, type SheetClassInput } from "./sheetClassData";
import type { CharacterClass } from "@/types/multiclass.types";

const defs = { system: [{ id: "f", hit_die: 10 }, { id: "w", hit_die: 6 }], custom: [], subclasses: [] } as unknown as SheetClassInput["definitions"];
const row = (id: string, definition: string, levels: number, hit_dice_used: number) =>
  ({ id, levels, hit_dice_used, class_definition_id: definition, class_definition_kind: "system" }) as unknown as CharacterClass;

describe("sheetHitDice", () => {
  // Bug caught: the live sheet said "5d10" for a Fighter who had spent two dice, because it read one counter for the character.
  it("says what is left of each kind of die, from each row's own spent count", () => {
    const pool = sheetHitDice({ rows: [row("a", "f", 3, 1), row("b", "w", 3, 0)], definitions: defs });
    expect(pool).toEqual([{ die: 10, count: 3, left: 2 }, { die: 6, count: 3, left: 3 }]);
    expect(formatHitDiceLeft(pool)).toBe("2d10 + 3d6");
  });

  // Bug caught: two rows on one die were counted once, or a spend of one row came off the other.
  it("adds the rows that play the same die, each against its own spend", () => {
    const pool = sheetHitDice({ rows: [row("a", "f", 2, 2), row("b", "f", 3, 1)], definitions: defs });
    expect(pool).toEqual([{ die: 10, count: 5, left: 2 }]);
  });

  it("never reads below none left", () => {
    expect(sheetHitDice({ rows: [row("a", "f", 2, 9)], definitions: defs })[0].left).toBe(0);
  });
});
