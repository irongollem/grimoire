import type { AppliedCondition } from "@/types/condition.types";
import { describe, expect, it } from "vitest";
import type { AttackStructure, SaveStructure } from "@/types/statBlock.types";
import { halveDamage, halveParts, imposedCondition, resolveAttackAction, resolveSaveAction } from "./resolveAction.ts";

const attack: AttackStructure = {
  delivery: "melee",
  bonus: 5,
  hit: [{ dice: "1d8+3", type: "slashing" }, { dice: "2d6", type: "poison" }],
};
const save: SaveStructure = { ability: "dex", dc: 14, fail: [{ dice: "8d6", type: "fire" }], success: "half", conditions: [{ name: "Prone" }] };

describe("halveDamage", () => {
  // SRD 5.2 "Damage Rolls": half damage rounds down
  it.each([[7, 3], [8, 4]])("%i -> %i", (a, e) => expect(halveDamage(a)).toBe(e));
});

describe("resolveAttackAction", () => {
  const input = { attack, targetAc: 15, target: { conditions: [] as AppliedCondition[] }, withinFiveFeet: true, ruleset: "2014" as const };
  it("miss returns no damage", () => {
    const r = resolveAttackAction({ ...input, d20: 5 });
    expect(r.roll.hit).toBe(false);
    expect(r.damageToRoll).toBeNull();
  });
  it("hit returns each part", () => {
    const r = resolveAttackAction({ ...input, d20: 12 });
    expect(r.damageToRoll).toHaveLength(2);
    expect(r.damageToRoll?.[0].parsed.terms[0].count).toBe(1);
  });
  // SRD 5.2 "Critical Hits": roll the damage dice twice, add the modifier once
  it("nat 20 doubles dice", () => {
    const r = resolveAttackAction({ ...input, d20: 20 });
    expect(r.damageToRoll?.[1].parsed.terms[0].count).toBe(4);
    expect(r.damageToRoll?.[0].parsed.modifier).toBe(3);
  });
  // SRD 5.2 "Paralyzed": an attack that hits from within 5 feet is a critical hit
  it("hit on a Paralyzed adjacent target auto-crits", () => {
    const r = resolveAttackAction({ ...input, d20: 12, target: { conditions: [{ name: "Paralyzed" }] } });
    expect(r.roll.critical).toBe(true);
    expect(r.damageToRoll?.[0].parsed.terms[0].count).toBe(2);
  });
  it("no auto-crit at range", () => {
    expect(resolveAttackAction({ ...input, d20: 12, target: { conditions: [{ name: "Paralyzed" }] }, withinFiveFeet: false }).roll.critical).toBe(false);
  });
});

describe("resolveSaveAction", () => {
  const base = { save, saveBonus: 2, targetConditions: [] as AppliedCondition[] };
  it("failure: full damage plus conditions", () => {
    const r = resolveSaveAction({ ...base, d20: 5 });
    expect(r).toMatchObject({ damageMultiplier: 1, conditionsImposed: [{ name: "Prone" }] });
  });
  it("success with half", () => {
    expect(resolveSaveAction({ ...base, d20: 12 })).toMatchObject({ damageMultiplier: 0.5, conditionsImposed: [] });
  });
  it("success with none", () => {
    expect(resolveSaveAction({ ...base, save: { ...save, success: "none" }, d20: 12 }).damageMultiplier).toBe(0);
  });
  // SRD 5.2 "Stunned": automatically fails Strength and Dexterity saves
  it("auto-fails Dex while Stunned despite a natural 20", () => {
    const r = resolveSaveAction({ ...base, d20: 20, saveBonus: 10, targetConditions: [{ name: "Stunned" }] });
    expect(r.roll.success).toBe(false);
    expect(r.damageMultiplier).toBe(1);
  });
  it("Stunned does not auto-fail a Wis save", () => {
    const r = resolveSaveAction({ ...base, save: { ...save, ability: "wis" }, d20: 20, targetConditions: [{ name: "Stunned" }] });
    expect(r.roll.success).toBe(true);
  });
});

describe("halveParts", () => {
  // SRD 5.2 "Damage Rolls": rounding applies once to the whole roll (7 fire + 7 poison halves to 7)
  const sum = (parts: Array<{ amount: number }>) => parts.reduce((n, p) => n + p.amount, 0);
  it("a single odd part rounds down", () => expect(halveParts([{ amount: 5, type: "fire" }])).toEqual([{ amount: 2, type: "fire" }]));
  it("3+3+3 sums to 4, spare points to the earliest ties", () => {
    const out = halveParts([{ amount: 3, type: "fire" }, { amount: 3, type: "cold" }, { amount: 3, type: null }]);
    expect(out.map((p) => p.amount)).toEqual([2, 1, 1]);
  });
  it("keeps each part's type so a resisted half part is still resisted afterwards", () => {
    const out = halveParts([{ amount: 7, type: "fire" }, { amount: 7, type: "cold" }]);
    expect(out).toEqual([{ amount: 4, type: "fire" }, { amount: 3, type: "cold" }]);
    // Resistance to fire then halves the 4 once more: 2 + 3 = 5.
    expect(halveDamage(out[0].amount) + out[1].amount).toBe(5);
  });
  it("an even total loses nothing", () => expect(sum(halveParts([{ amount: 4, type: "fire" }, { amount: 6, type: "cold" }]))).toBe(5));
});

describe("imposedCondition", () => {
  const hold: SaveStructure = { ability: "con", dc: 10, fail: [], success: "none", conditions: [{ name: "Paralyzed" }] };
  const source = { id: "ghoul-1", spell: "Claws" };

  it("records the source, and no end when the save states none", () => {
    expect(imposedCondition(hold, hold.conditions[0], source)).toEqual({ name: "Paralyzed", source });
  });

  it("fills a save-ends repeat with the save's own ability and DC (#1050)", () => {
    expect(imposedCondition(hold, { name: "Paralyzed", ends: { kind: "save", at: "end" } }, source).ends).toEqual({
      kind: "save",
      ability: "con",
      dc: 10,
      at: "end",
    });
  });

  it("keeps the ability and DC of a repeat that is another save", () => {
    const stream: SaveStructure = { ...hold, ability: "dex", dc: 15 };
    const condition = { name: "Paralyzed" as const, ends: { kind: "save" as const, at: "end" as const, ability: "con" as const, dc: 14 } };
    expect(imposedCondition(stream, condition, source).ends).toEqual({ kind: "save", ability: "con", dc: 14, at: "end" });
  });

  it("copies a turn or rounds end unarmed, so the turn hooks arm it", () => {
    const turn = imposedCondition(hold, { name: "Paralyzed", ends: { kind: "turn", at: "end", of: "source" } }, source);
    expect(turn.ends).toEqual({ kind: "turn", at: "end", of: "source" });
    expect(imposedCondition(hold, { name: "Paralyzed", ends: { kind: "rounds", remaining: 10 } }, source).ends).toEqual({
      kind: "rounds",
      remaining: 10,
    });
  });

  it("carries a save end's round cap, and only when it has one (#1055)", () => {
    const capped = imposedCondition(hold, { name: "Paralyzed", ends: { kind: "save", at: "end", remaining: 10 } }, source);
    expect(capped.ends).toEqual({ kind: "save", ability: "con", dc: 10, at: "end", remaining: 10 });
    expect(imposedCondition(hold, { name: "Paralyzed", ends: { kind: "save", at: "end" } }, source).ends).not.toHaveProperty("remaining");
  });

  it("gives each condition of one save its own end (#1055)", () => {
    const alp: SaveStructure = {
      ...hold,
      conditions: [
        { name: "Frightened", ends: { kind: "rounds", remaining: 10 } },
        { name: "Restrained", ends: { kind: "save", at: "end", remaining: 10 } },
      ],
    };
    expect(resolveSaveAction({ save: alp, d20: 1, saveBonus: 0, targetConditions: [] }).conditionsImposed).toEqual(alp.conditions);
    const [frightened, restrained] = alp.conditions.map((c) => imposedCondition(alp, c, source));
    expect(frightened.ends).toEqual({ kind: "rounds", remaining: 10 });
    expect(restrained.ends).toEqual({ kind: "save", ability: "con", dc: 10, at: "end", remaining: 10 });
  });
});
