import { describe, expect, it } from "vitest";
import { rollDice } from "./dice";
import { rollWithRules, type DiceRules } from "./diceRules";
import { applyDieRules, showRerolls } from "./dieRules";

/** A die source that hands out the given faces in order. */
const dealt = (...faces: number[]) => {
  const left = [...faces];
  return () => {
    const next = left.shift();
    if (next === undefined) throw new Error("more dice rolled than the test dealt");
    return next;
  };
};

describe("applyDieRules", () => {
  // RULE Great Weapon Fighting 2014 (SRD 5.1): "reroll the die and must use the new roll, even if the new roll is a 1 or a 2".
  // Bug caught: a rerolled 1 kept (no reroll), or the new roll rerolled again until it was good (the new roll stands, once).
  it("rolls a die at or below the threshold again once and keeps the new face, even when it is low", () => {
    const out = applyDieRules({ 6: [1, 2, 3] }, [{ sides: 6, count: 3, rerollUpTo: 2 }], dealt(2, 1));
    expect(out.faces[6]).toEqual([2, 1, 3]);
    expect(out.rerolled).toEqual([{ sides: 6, index: 0, first: 1 }, { sides: 6, index: 1, first: 2 }]);
  });
  // Bug caught: the rule on the weapon's two dice rerolling the rider's dice too ("only the weapon's own dice", Sage Advice).
  it("covers only the first dice up to the rule's count", () => {
    const out = applyDieRules({ 6: [1, 1, 1, 1] }, [{ sides: 6, count: 2, rerollUpTo: 2 }], dealt(5, 6));
    expect(out.faces[6]).toEqual([5, 6, 1, 1]);
  });
  // RULE Great Weapon Fighting 2024 (SRD 5.2): "you can treat any 1 or 2 on a damage die as a 3". Bug caught: the floor shown in the total but not in the die, or applied to a die above it.
  it("counts a face below the floor as the floor and leaves a higher one alone", () => {
    expect(applyDieRules({ 8: [1, 2, 3, 8] }, [{ sides: 8, count: 4, minFace: 3 }], null).faces[8]).toEqual([3, 3, 3, 8]);
  });
  // Bug caught: a typed physical roll having dice thrown for it (no `roll` is given), or the floor skipped on its faces.
  it("rolls nothing when there is no die to throw, and still raises a typed face to the floor", () => {
    const out = applyDieRules({ 6: [1, 6] }, [{ sides: 6, count: 2, rerollUpTo: 2, minFace: 3 }], null);
    expect(out.faces[6]).toEqual([3, 6]);
    expect(out.rerolled).toEqual([]);
  });
  // Bug caught: a rule on d6 touching the d8s of the pool.
  it("leaves other die sizes alone", () => {
    expect(applyDieRules({ 6: [1], 8: [1] }, [{ sides: 6, count: 1, minFace: 3 }], null).faces).toEqual({ 6: [3], 8: [1] });
  });
});

describe("showRerolls", () => {
  const plain = { total: 0, label: "", modifier: 0, isCrit: false, isFumble: false };
  // Bug caught: the dropped first face missing from the chat, or placed against the wrong die, so the line reads as dice that were never rolled.
  it("puts each first face after the die that replaced it, struck out, without moving the total", () => {
    const faces = { 6: [4, 2], 8: [3] };
    const scored = { ...plain, total: 9, breakdown: [{ val: 4, dropped: false }, { val: 2, dropped: false }, { val: 3, dropped: false }] };
    const shown = showRerolls(scored, faces, [{ sides: 6, index: 1, first: 1 }, { sides: 8, index: 0, first: 2 }]);
    expect(shown.breakdown).toEqual([
      { val: 4, dropped: false }, { val: 2, dropped: false }, { val: 1, dropped: true }, { val: 3, dropped: false }, { val: 2, dropped: true },
    ]);
    expect(shown.total).toBe(9);
  });
});

describe("rolling a pool under die rules", () => {
  // Bug caught: the total and the breakdown disagreeing (the rule applied to one and not the other).
  it("rollDice: the breakdown's kept dice add up to the total, and the struck-out first faces are shown", () => {
    // 2d6+3 with the first die a 1: rolled again to a 5.
    const result = rollDice({ 6: 2 }, 3, dealt(1, 4, 5), [{ sides: 6, count: 2, rerollUpTo: 2 }]);
    expect(result.breakdown).toEqual([{ val: 5, dropped: false }, { val: 1, dropped: true }, { val: 4, dropped: false }]);
    expect(result.total).toBe(5 + 4 + 3);
    expect(result.breakdown.filter((d) => !d.dropped).reduce((n, d) => n + d.val, 0) + result.modifier).toBe(result.total);
  });
  it("rollDice: a raised die is shown at its counted value", () => {
    const result = rollDice({ 12: 1 }, 0, dealt(2), [{ sides: 12, count: 1, minFace: 3 }]);
    expect(result.breakdown).toEqual([{ val: 3, dropped: false }]);
    expect(result.total).toBe(3);
  });
  it("rollDice: no rules, no change", () => {
    expect(rollDice({ 6: 1 }, 0, dealt(1)).total).toBe(1);
  });

  // The neutral roll under a system's rules: the dice rules score the faces that stand, so the reroll is in the system's own total.
  const sum: DiceRules = {
    options: [],
    optionAppliesTo: () => false,
    facesNeeded: (_s, count) => count,
    score: (_counts, modifier, _m, faces) => {
      const breakdown = Object.values(faces).flatMap((f) => (f ?? []).map((val) => ({ val, dropped: false })));
      return { total: breakdown.reduce((n, d) => n + d.val, modifier), label: "", modifier, breakdown, isCrit: false, isFumble: false };
    },
    combine: () => "normal",
    tagLabel: (l) => l,
    explain: () => "",
  };
  it("rollWithRules: scores the faces after the reroll and shows the first face struck out", () => {
    const result = rollWithRules(sum, { 6: 1 }, 2, "normal", dealt(1, 6), { dieRules: [{ sides: 6, count: 1, rerollUpTo: 2 }] });
    expect(result.total).toBe(8);
    expect(result.breakdown).toEqual([{ val: 6, dropped: false }, { val: 1, dropped: true }]);
  });
});
