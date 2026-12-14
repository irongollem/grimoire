import { describe, expect, it, vi } from "vitest";
import { dnd5eDiceRules } from "../../systems/dnd5e/dice/rules.ts";
import { rollWithRules, type Thrown } from "./diceRules.ts";
import { needsNewDie, optionChangesPool, rescore } from "./rescore.ts";

const rules = dnd5eDiceRules;
const d20 = (faces: number[], modes: string[], extra: Partial<Thrown> = {}): Thrown => ({ counts: { 20: 1 }, faces: { 20: faces }, modes, ...extra });
const never = () => {
  throw new Error("no die should be thrown");
};

describe("rescore", () => {
  // PHB 2014 "Advantage and Disadvantage": one of each and the roll is straight. The card was rolled 7 then 14 with disadvantage
  // (+5 = 12); the DM's "advantage applies" cancels it, so the first die thrown stands: 7 + 5 = 12, the 14 shown dropped.
  // Faces in this order so the test fails if the rescore keeps the higher or the lower die instead of the first.
  it("advantage applied to a disadvantage card cancels it: the first die stands", () => {
    const r = rescore(rules, d20([7, 14], ["disadvantage"]), 5, "d20+5 (Dis)", "advantage", never);
    expect(r.total).toBe(12);
    expect(r.breakdown).toEqual([{ val: 7, dropped: false }, { val: 14, dropped: true }]);
    expect(r.label).toBe("d20+5");
  });

  it("straight on a disadvantage card keeps the first die and shows the second as dropped", () => {
    const r = rescore(rules, d20([7, 14], ["disadvantage"]), 5, "d20+5 (Dis)", "normal", never);
    expect(r.total).toBe(12);
    expect(r.breakdown).toEqual([{ val: 7, dropped: false }, { val: 14, dropped: true }]);
    expect(r.thrown.modes).toEqual([]);
  });

  it("an advantage on a card with no other source takes the higher die", () => {
    const r = rescore(rules, d20([7, 14], []), 5, "d20+5", "advantage", never);
    expect(r.total).toBe(19);
    expect(r.label).toBe("d20+5 (Adv)");
  });

  it("a floor lifts the natural face again, never the shown die twice", () => {
    // Reliable Talent: floor 10, natural 4, bonus +3 = 13 straight, and 13 again after a round trip.
    const t = d20([4, 3], [], { floor: 10 });
    const r = rescore(rules, t, 3, "d20+3", "normal", never);
    expect(r.total).toBe(13);
    expect(r.breakdown[0]).toEqual({ val: 10, dropped: false });
    const again = rescore(rules, r.thrown, 3, r.label, "normal", never);
    expect(again.total).toBe(13);
  });

  it("a wider critical range survives a rescore", () => {
    const r = rescore(rules, d20([19, 3], ["disadvantage"], { critFrom: 19 }), 0, "d20", "advantage", never);
    // adv cancels dis: the first die, a 19, stands.
    expect(r.isCrit).toBe(true);
    expect(r.critNeedsHit).toBe(true);
  });

  it("a card with one die thrown calls throwDie once for advantage, and keeps the face when taken back to straight", () => {
    const throwDie = vi.fn(() => 17);
    const r = rescore(rules, d20([8], []), 0, "d20", "advantage", throwDie);
    expect(throwDie).toHaveBeenCalledTimes(1);
    expect(throwDie).toHaveBeenCalledWith(20);
    expect(r.total).toBe(17);
    expect(r.thrown.faces[20]).toEqual([8, 17]);
    const back = rescore(rules, { ...r.thrown, modes: [] }, 0, r.label, "normal", never);
    expect(back.total).toBe(8);
    expect(back.thrown.faces[20]).toEqual([8, 17]);
    expect(back.breakdown).toEqual([{ val: 8, dropped: false }, { val: 17, dropped: true }]);
  });
});

describe("optionChangesPool and needsNewDie", () => {
  it("advantage on a card that already holds advantage and disadvantage changes nothing", () => {
    expect(optionChangesPool(rules, d20([14, 7], ["advantage", "disadvantage"]), "advantage")).toBe(false);
  });

  it("advantage on a straight d20 card changes the pool, and needs a second die when only one was thrown", () => {
    expect(optionChangesPool(rules, d20([14], []), "advantage")).toBe(true);
    expect(needsNewDie(rules, d20([14], []), "advantage")).toBe(true);
    expect(needsNewDie(rules, d20([14, 7], []), "advantage")).toBe(false);
  });

  it("an option does nothing to a pool of damage dice", () => {
    expect(optionChangesPool(rules, { counts: { 6: 2 }, faces: { 6: [3, 4] }, modes: [] }, "advantage")).toBe(false);
  });

  it("straight on a card that stands on disadvantage changes the pool", () => {
    expect(optionChangesPool(rules, d20([14, 7], ["disadvantage"]), "normal")).toBe(true);
  });
});

describe("rollWithRules keeps what was thrown", () => {
  it("attaches the natural faces in throw order, with the sources of the mode", () => {
    const seq = [5, 18];
    const r = rollWithRules(rules, { 20: 1 }, 2, "advantage", () => seq.shift() ?? 1, { modes: ["advantage"], floor: 10 });
    expect(r.thrown?.faces[20]).toEqual([5, 18]);
    expect(r.thrown?.modes).toEqual(["advantage"]);
    expect(r.thrown?.floor).toBe(10);
  });

  it("with no modes given, a non-normal mode is the one source", () => {
    expect(rollWithRules(rules, { 20: 1 }, 0, "disadvantage", () => 4).thrown?.modes).toEqual(["disadvantage"]);
    expect(rollWithRules(rules, { 20: 1 }, 0, "normal", () => 4).thrown?.modes).toEqual([]);
  });
});
