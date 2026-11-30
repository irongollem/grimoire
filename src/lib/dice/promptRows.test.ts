import { describe, expect, it } from "vitest";
import { plainDiceRules } from "./plainDiceRules";
import { buildPromptRows, rowsComplete, rowsToFaces } from "./promptRows";
import type { DiceRules } from "./diceRules";

/** Two d20 faces with "up", as 5e does with advantage. */
const rules: DiceRules = {
  ...plainDiceRules,
  options: [{ key: "up", label: "Up", short: "Up", hint: "keep higher", tone: "success" }],
  facesNeeded: (sides, count, mode) => (sides === 20 && count === 1 && mode === "up" ? 2 : count),
};

describe("buildPromptRows", () => {
  it("asks for a bonus d20 in its own row, apart from the roll's d20", () => {
    const rows = buildPromptRows(rules, { 20: 1 }, { mode: "up", bonus: [{ sides: 20, sign: 1 }] });
    expect(rows.map((r) => [r.key, r.inputs.length])).toEqual([
      ["main-20", 2],
      ["bonus-20-1", 1],
    ]);
  });

  it("makes one row of inputs for several bonus dice of one size and sign", () => {
    const rows = buildPromptRows(rules, {}, { mode: "normal", bonus: [{ sides: 4, sign: 1 }, { sides: 4, sign: 1 }, { sides: 4, sign: -1 }] });
    expect(rows.map((r) => [r.key, r.inputs.length])).toEqual([
      ["bonus-4-1", 2],
      ["bonus-4--1", 1],
    ]);
  });

  it("keeps typed faces when a tick changes the plan", () => {
    const first = buildPromptRows(rules, { 20: 1 }, { mode: "normal", bonus: [] });
    first[0].inputs[0] = 14;
    const next = buildPromptRows(rules, { 20: 1 }, { mode: "up", bonus: [] }, first);
    expect(next[0].inputs).toEqual([14, null]);
  });
});

describe("rowsToFaces", () => {
  it("pairs each bonus face with its own die's sign even when an earlier row is empty", () => {
    const rows = buildPromptRows(rules, {}, { mode: "normal", bonus: [{ sides: 4, sign: 1 }, { sides: 4, sign: -1 }] });
    rows[1].inputs[0] = 3;
    const { bonus, bonusFaces } = rowsToFaces(rows);
    expect(bonus).toEqual([{ sides: 4, sign: -1 }]);
    expect(bonusFaces).toEqual([3]);
    expect(rowsComplete(rows)).toBe(false);
  });

  it("refuses a face a die cannot show", () => {
    const rows = buildPromptRows(rules, { 6: 1 }, { mode: "normal", bonus: [] });
    rows[0].inputs[0] = 7;
    expect(rowsComplete(rows)).toBe(false);
    expect(rowsToFaces(rows).faces[6]).toEqual([]);
  });
});
