import { describe, expect, it } from "vitest";
import { CONDITIONS, getExhaustionD20Penalty, hasAttackDisadvantage, hasCheckDisadvantage, hasSaveDisadvantage } from "../../../rules/conditions.ts";
import { attackRollMode, autoCritOnHit } from "../../../rules/combat/attackRoll.ts";
import { movementBudgetFeet } from "../../../rules/fight/terrain/movementBudget.ts";
import type { AppliedCondition } from "../../../types/condition.types.ts";
import { RULESET_KEYS } from "../../../types/ruleset.types.ts";
import type { AbilityKey } from "./effects.types.ts";
import { resolveAutoCrit, resolveD20, resolveSpeed } from "./resolve.ts";
import type { EngineSubject } from "./subject.types.ts";

/**
 * Wave 4 swaps the callers of the bespoke condition predicates for the engine. This holds the table to today's
 * predicates first, over every condition the app knows, every exhaustion level and every pair, in both editions.
 */

const creature = (conditions: AppliedCondition[]): EngineSubject => ({
  level: 5,
  proficiencyBonus: 3,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  conditions,
  features: [],
  armor: "none",
  shield: false,
  toggles: [],
  speeds: { walk: 30 },
  senses: {},
  size: "medium",
});

const ABILITIES: AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

/** Every condition name the app lists, a free-text one the table must ignore, and each exhaustion level. */
const SINGLES: AppliedCondition[] = [
  ...CONDITIONS.filter((name) => name !== "Exhaustion").map((name) => ({ name })),
  { name: "Cursed" },
  ...[0, 1, 2, 3, 4, 5, 6].map((level) => ({ name: "Exhaustion", level })),
];
// A creature holds one record per name (`AppliedCondition`), so a pair is two different names.
const PAIRS: AppliedCondition[][] = SINGLES.flatMap((a) => SINGLES.filter((b) => b.name !== a.name).map((b) => [a, b]));
const SETS: AppliedCondition[][] = [[], ...SINGLES.map((c) => [c]), ...PAIRS];

describe("the condition table agrees with the predicates it replaces", () => {
  for (const ruleset of RULESET_KEYS) {
    describe(ruleset, () => {
      // Bug caught: a condition added to the table with the wrong edition's exhaustion tier, or left out of it.
      it("attack rolls: disadvantage exactly where hasAttackDisadvantage says so", () => {
        for (const conditions of SETS) {
          const old = attackRollMode({ attackerConditions: conditions, targetConditions: [], delivery: "melee", withinFiveFeet: true, ruleset });
          const mode = resolveD20(creature(conditions), { ruleset, test: { roll: "attack", delivery: "melee", within_five_feet: true } }).value.mode;
          // attackRollMode also gives an Invisible or Hidden attacker advantage, which the table carries too.
          expect(mode, JSON.stringify(conditions)).toBe(old.mode);
          if (!conditions.some((c) => c.name === "Invisible" || c.name === "Hidden")) expect(mode === "disadvantage", JSON.stringify(conditions)).toBe(hasAttackDisadvantage(conditions, ruleset));
        }
      });

      it("ability checks: disadvantage exactly where hasCheckDisadvantage says so", () => {
        for (const conditions of SETS) {
          for (const ability of ABILITIES) {
            const mode = resolveD20(creature(conditions), { ruleset, test: { roll: "check", ability } }).value.mode;
            expect(mode === "disadvantage", JSON.stringify(conditions)).toBe(hasCheckDisadvantage(conditions, ruleset));
            expect(mode === "advantage").toBe(false);
          }
        }
      });

      it("saving throws: disadvantage exactly where hasSaveDisadvantage says so, per ability", () => {
        for (const conditions of SETS) {
          for (const ability of ABILITIES) {
            const mode = resolveD20(creature(conditions), { ruleset, test: { roll: "save", ability } }).value.mode;
            expect(mode === "disadvantage", `${ability} ${JSON.stringify(conditions)}`).toBe(hasSaveDisadvantage(conditions, ability, ruleset));
          }
        }
      });

      it("the d20 penalty equals getExhaustionD20Penalty on every kind of test", () => {
        for (const conditions of SETS) {
          for (const test of [{ roll: "attack" }, { roll: "check", ability: "str" }, { roll: "save", ability: "str" }] as const) {
            const { bonus } = resolveD20(creature(conditions), { ruleset, test }).value;
            // `-0` and `0` are the same penalty.
            expect(bonus + 0, JSON.stringify(conditions)).toBe(getExhaustionD20Penalty(conditions, ruleset) + 0);
          }
        }
      });

      it("Speed equals movementBudgetFeet before any movement is spent, for an even and an odd base", () => {
        for (const conditions of SETS) {
          for (const walk of [30, 35]) {
            const subject = { ...creature(conditions), speeds: { walk } };
            const old = movementBudgetFeet({ speed: walk, movementUsed: undefined, conditions, ruleset });
            expect(resolveSpeed(subject, { ruleset }).value, `${walk} ${JSON.stringify(conditions)}`).toBe(old);
          }
        }
      });

      // Bug caught: the attacked-side sets dropped into the attacker's own roll, or a Prone target read at the wrong distance.
      it("an attack on a creature in a condition reads as attackRollMode does, for both distances and deliveries", () => {
        for (const attacker of [[], ...SINGLES.map((c) => [c])]) {
          for (const target of SETS.filter((s) => s.length <= 1)) {
            for (const withinFiveFeet of [true, false]) {
              for (const delivery of ["melee", "ranged"] as const) {
                const old = attackRollMode({ attackerConditions: attacker, targetConditions: target, delivery, withinFiveFeet, ruleset }).mode;
                const mode = resolveD20(creature(attacker), {
                  ruleset,
                  test: { roll: "attack", delivery, within_five_feet: withinFiveFeet },
                  target: creature(target),
                }).value.mode;
                expect(mode, `${JSON.stringify(attacker)} -> ${JSON.stringify(target)} ${delivery} ${withinFiveFeet}`).toBe(old);
              }
            }
          }
        }
      });
    });
  }
});

describe("auto-critical hits agree with autoCritOnHit", () => {
  // Bug caught: Paralyzed or Unconscious left out of the table, or the 5 ft limit lost, so a ranged hit crit.
  for (const ruleset of RULESET_KEYS) {
    it(`${ruleset}: every target condition set, at both distances`, () => {
      for (const target of SETS) {
        for (const withinFiveFeet of [true, false]) {
          const mode = resolveAutoCrit(creature([]), { ruleset, test: { roll: "attack", within_five_feet: withinFiveFeet }, target: creature(target) }).value;
          expect(mode, `${JSON.stringify(target)} ${withinFiveFeet}`).toBe(autoCritOnHit(target, withinFiveFeet));
        }
      }
    });
  }
});

describe("the table's own shape", () => {
  it("ignores a condition it has no entry for", () => {
    expect(resolveD20(creature([{ name: "Cursed" }]), { ruleset: "2024", test: { roll: "attack" } }).reasons).toEqual([]);
  });

  it("Stunned stops movement in 2014 only, as the movement budget does", () => {
    expect(resolveSpeed(creature([{ name: "Stunned" }]), { ruleset: "2014" }).value).toBe(0);
    expect(resolveSpeed(creature([{ name: "Stunned" }]), { ruleset: "2024" }).value).toBe(30);
  });
});
