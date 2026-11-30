import { afterEach, describe, expect, it, vi } from "vitest";
import { rollWithRules, type RollModeKey } from "@/lib/dice/diceRules";
import type { DieSize } from "@/lib/dice/dice";
import { scoreRoll } from "./d20Roll";
import { dnd5eDiceRules } from "./rules";

/** A digital 5e roll, through the same contract the neutral surfaces use. */
function rollDiceWithMode(counts: Partial<Record<DieSize, number>>, modifier: number, mode: RollModeKey) {
  return rollWithRules(dnd5eDiceRules, counts, modifier, mode);
}

describe("a 5e roll through dnd5eDiceRules", () => {
  afterEach(() => vi.restoreAllMocks());

  // rollDie(sides) = floor(random * sides) + 1, so 0 rolls a 1 and 0.99 rolls the top face.
  function queue(...values: number[]) {
    const spy = vi.spyOn(Math, "random");
    for (const v of values) spy.mockReturnValueOnce(v);
  }

  it("advantage keeps the higher d20 and marks the other dropped (5e PHB 'Advantage and Disadvantage')", () => {
    queue(0, 0.99);
    const r = rollDiceWithMode({ 20: 1 }, 3, "advantage");
    expect(r.breakdown).toEqual([
      { val: 20, dropped: false },
      { val: 1, dropped: true },
    ]);
    expect(r.total).toBe(23);
    expect(r.isCrit).toBe(true);
    expect(r.isFumble).toBe(false);
    expect(r.label.endsWith(" (Adv)")).toBe(true);
  });

  it("disadvantage keeps the lower d20", () => {
    queue(0.99, 0);
    const r = rollDiceWithMode({ 20: 1 }, -2, "disadvantage");
    expect(r.total).toBe(-1);
    expect(r.isFumble).toBe(true);
    expect(r.isCrit).toBe(false);
    expect(r.label.endsWith(" (Dis)")).toBe(true);
  });

  it("sums a plain pool and adds the modifier", () => {
    queue(0.99, 0.5); // smallest die rolls first: d6 -> 6, d8 -> 5
    const r = rollDiceWithMode({ 6: 1, 8: 1 }, 2, "normal");
    expect(r.total).toBe(13);
    expect(r.isCrit).toBe(false);
  });

  it("labels the modifier once with its own sign, never as ++3 or +-2", () => {
    queue(0.5, 0.5);
    expect(rollDiceWithMode({ 20: 1 }, 3, "advantage").label).toBe("1d20+3 (Adv)");
    queue(0.5, 0.5);
    expect(rollDiceWithMode({ 20: 1 }, -2, "disadvantage").label).toBe("1d20-2 (Dis)");
    queue(0.5, 0.5);
    expect(rollDiceWithMode({ 6: 1, 8: 1 }, 0, "normal").label).toBe("1d6+1d8");
  });

  it("a mode on a pool without a d20 neither tags the label nor rolls twice", () => {
    queue(0.5);
    const r = rollDiceWithMode({ 6: 1 }, 0, "advantage");
    expect(r.label).toBe("1d6");
    expect(r.breakdown).toHaveLength(1);
  });

  it("a mode on several d20s keeps them all and does not claim (Adv) on the label", () => {
    queue(0.5, 0.5);
    const r = rollDiceWithMode({ 20: 2 }, 0, "advantage");
    expect(r.label).toBe("2d20");
    expect(r.breakdown.filter((d) => !d.dropped)).toHaveLength(2);
  });

  it("a natural 20 on a lone d20 in normal mode is a crit", () => {
    queue(0.99);
    expect(rollDiceWithMode({ 20: 1 }, 0, "normal").isCrit).toBe(true);
  });
});

describe("scoreRoll (a physical roll typed in by a player)", () => {
  it("labels the modifier once with its own sign (regression: the manual path printed 1d20++3)", () => {
    expect(scoreRoll({ 20: 1 }, 3, "advantage", { 20: [4, 17] }).label).toBe("1d20+3 (Adv)");
    expect(scoreRoll({ 6: 2 }, -1, "normal", { 6: [2, 5] }).label).toBe("2d6-1");
  });

  it("keeps the lower of two typed d20s under disadvantage, and a kept 1 is a fumble", () => {
    const r = scoreRoll({ 20: 1 }, 0, "disadvantage", { 20: [1, 19] });
    expect(r.breakdown).toEqual([
      { val: 1, dropped: false },
      { val: 19, dropped: true },
    ]);
    expect(r.total).toBe(1);
    expect(r.isFumble).toBe(true);
  });

  it("does not let a dropped natural 20 count as a crit", () => {
    expect(scoreRoll({ 20: 1 }, 0, "disadvantage", { 20: [20, 3] }).isCrit).toBe(false);
  });

  it("ignores faces typed for a die the pool does not hold", () => {
    expect(scoreRoll({ 6: 1 }, 0, "normal", { 6: [4], 20: [20] }).total).toBe(4);
  });
});

describe("a 5e roll with bonus dice and a floor", () => {
  const bonus = (sides: DieSize, sign: 1 | -1) => ({ sides, sign });

  it("raises a kept d20 below the floor in the total and the shown die (Reliable Talent)", () => {
    const r = scoreRoll({ 20: 1 }, 5, "normal", { 20: [4] }, { floor: 10 });
    expect(r.total).toBe(15);
    expect(r.breakdown).toEqual([{ val: 10, dropped: false }]);
  });

  it("leaves a d20 at or above the floor alone", () => {
    expect(scoreRoll({ 20: 1 }, 0, "normal", { 20: [14] }, { floor: 10 }).total).toBe(14);
  });

  it("still calls a natural 1 a fumble when the floor lifts it", () => {
    const r = scoreRoll({ 20: 1 }, 0, "normal", { 20: [1] }, { floor: 10 });
    expect(r.total).toBe(10);
    expect(r.isFumble).toBe(true);
  });

  it("reads the floor after advantage: the kept die is raised, the dropped die is shown as rolled", () => {
    const r = scoreRoll({ 20: 1 }, 0, "advantage", { 20: [3, 6] }, { floor: 10 });
    expect(r.breakdown).toEqual([
      { val: 10, dropped: false },
      { val: 3, dropped: true },
    ]);
    expect(r.total).toBe(10);
  });

  it("does not raise any d20 of a pool of several (the floor is a single check's)", () => {
    expect(scoreRoll({ 20: 2 }, 0, "normal", { 20: [3, 4] }, { floor: 10 }).total).toBe(7);
  });

  it("does not raise a damage die (the floor is the d20's)", () => {
    expect(scoreRoll({ 6: 1 }, 0, "normal", { 6: [2] }, { floor: 10 }).total).toBe(2);
  });

  it("adds bonus dice after the roll with their sign, in the breakdown and the label", () => {
    const r = scoreRoll({ 20: 1 }, 2, "normal", { 20: [12] }, { bonus: [bonus(4, 1), bonus(4, -1)], bonusFaces: [3, 1] });
    expect(r.total).toBe(12 + 2 + 3 - 1);
    expect(r.breakdown).toEqual([
      { val: 12, dropped: false },
      { val: 3, dropped: false },
      { val: -1, dropped: false },
    ]);
    expect(r.label).toBe("1d20+2+1d4-1d4");
  });

  it("keeps advantage on the lone d20 beside a bonus d20 (the bonus is not a second pool d20)", () => {
    const r = scoreRoll({ 20: 1 }, 0, "advantage", { 20: [4, 15] }, { bonus: [bonus(20, 1)], bonusFaces: [7] });
    expect(r.breakdown[0]).toEqual({ val: 15, dropped: false });
    expect(r.total).toBe(15 + 7);
    expect(r.label.endsWith(" (Adv)")).toBe(true);
  });

  it("does not let a bonus d20 showing 20 or 1 make the roll a crit or fumble", () => {
    const r = scoreRoll({ 20: 1 }, 0, "normal", { 20: [9] }, { bonus: [bonus(20, 1), bonus(20, -1)], bonusFaces: [20, 1] });
    expect(r.isCrit).toBe(false);
    expect(r.isFumble).toBe(false);
  });

  it("keeps the roll's own d20 first so consumers find it by the first undropped die", () => {
    const r = scoreRoll({ 20: 1 }, 0, "disadvantage", { 20: [18, 6] }, { bonus: [bonus(4, 1)], bonusFaces: [2] });
    expect(r.breakdown.find((d) => !d.dropped)).toEqual({ val: 6, dropped: false });
  });

  it("rolls a face for every bonus die digitally, several of one size", () => {
    const spy = vi.spyOn(Math, "random");
    spy.mockReturnValueOnce(0.5).mockReturnValueOnce(0).mockReturnValueOnce(0.99);
    const r = rollWithRules(dnd5eDiceRules, { 20: 1 }, 0, "normal", undefined, { bonus: [bonus(4, 1), bonus(4, 1)] });
    expect(r.breakdown.map((d) => d.val)).toEqual([11, 1, 4]);
    vi.restoreAllMocks();
  });
});
