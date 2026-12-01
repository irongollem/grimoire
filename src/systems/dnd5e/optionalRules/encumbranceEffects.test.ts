import { describe, expect, it } from "vitest";
import type { BurdenLevel } from "../../../lib/inventory/pack.ts";
import { d20Subject } from "../../../rules/d20.ts";
import { creatureSpeeds } from "../../../rules/fight/creatureSpeed.ts";
import { attackRollMode } from "../../../rules/combat/attackRoll.ts";
import { saveRollMode } from "../../../rules/combat/savingThrow.ts";
import { reasonLines } from "../engine/reasons.ts";
import { askD20 } from "../engine/resolve.ts";
import type { D20Roll } from "../engine/effects.types.ts";
import { encumbranceEffects } from "./encumbranceEffects.ts";

const ask = (burden: BurdenLevel | undefined, test: D20Roll) => askD20(d20Subject({ conditions: [], ...(burden === undefined ? {} : { burden }) }), { ruleset: "2014", test });
const walk = (burden: BurdenLevel | undefined) => creatureSpeeds({ base: { walk: 30 }, creature: { conditions: [], ...(burden === undefined ? {} : { burden }) }, ruleset: "2014" }).speeds.walk;

describe("the Encumbrance variant as effects", () => {
  // PHB 2014 ch. 5 "Variant: Encumbrance": Speed drops by 10 feet past 5 x Strength, by 20 past 10 x Strength, and is 0 over the capacity.
  it.each<[BurdenLevel | undefined, number]>([
    [undefined, 30],
    ["unencumbered", 30],
    ["encumbered", 20],
    ["heavily_encumbered", 10],
    ["over_encumbered", 0],
  ])("a %s character walks %i feet of 30", (burden, feet) => {
    expect(walk(burden)).toBe(feet);
  });

  it("names the tier as the reason of a slower speed", () => {
    const speeds = creatureSpeeds({ base: { walk: 30 }, creature: { conditions: [], burden: "encumbered" }, ruleset: "2014" });
    expect(speeds.reasons.walk?.map((s) => s.source.label)).toEqual(["Encumbered"]);
  });

  it("does not hamper a roll below the heavy tier", () => {
    expect(ask("encumbered", { roll: "check", ability: "str" }).mode).toBe("normal");
    expect(ask("unencumbered", { roll: "save", ability: "dex" }).mode).toBe("normal");
  });

  // "Disadvantage on ability checks, attack rolls, and saving throws that use Strength, Dexterity, or Constitution."
  it.each<[string, D20Roll, "disadvantage" | "normal"]>([
    ["a Strength check", { roll: "check", ability: "str" }, "disadvantage"],
    ["a Dexterity check", { roll: "check", ability: "dex" }, "disadvantage"],
    ["a Constitution check", { roll: "check", ability: "con" }, "disadvantage"],
    ["an Intelligence check", { roll: "check", ability: "int" }, "normal"],
    ["a Wisdom check", { roll: "check", ability: "wis" }, "normal"],
    ["a Dexterity save", { roll: "save", ability: "dex" }, "disadvantage"],
    ["a Wisdom save", { roll: "save", ability: "wis" }, "normal"],
    ["a weapon attack", { roll: "attack", with: "weapon" }, "disadvantage"],
    ["an unarmed attack", { roll: "attack", with: "unarmed" }, "disadvantage"],
    ["a spell attack, made with the spellcasting ability", { roll: "attack", with: "spell" }, "normal"],
    ["an initiative roll, a Dexterity check", { roll: "initiative" }, "disadvantage"],
  ])("heavily encumbered: %s", (_name, test, mode) => {
    expect(ask("heavily_encumbered", test).mode).toBe(mode);
  });

  it("says why, in the tier's own name", () => {
    expect(reasonLines(ask("heavily_encumbered", { roll: "save", ability: "con" }).reasons)).toEqual(["Disadvantage: Heavily encumbered"]);
    expect(reasonLines(ask("over_encumbered", { roll: "check", ability: "str" }).reasons)).toEqual(["Disadvantage: Over encumbered"]);
  });

  it("keeps the disadvantage in the over-capacity tier, with a speed of 0", () => {
    expect(ask("over_encumbered", { roll: "attack", with: "weapon" }).mode).toBe("disadvantage");
    expect(encumbranceEffects("over_encumbered").some((s) => s.effect.kind === "speed" && s.effect.op === "cap")).toBe(true);
  });

  // PHB 2014 ch. 7: any number of advantages and disadvantages cancel to a straight roll.
  it("cancels against advantage from another source", () => {
    const attacked = attackRollMode({
      attacker: { conditions: [], burden: "heavily_encumbered" },
      target: { conditions: [{ name: "Paralyzed" }] },
      delivery: "melee",
      with: "weapon",
      withinFiveFeet: true,
      ruleset: "2014",
    });
    expect(attacked.mode).toBe("normal");
    expect(reasonLines(attacked.reasons)).toContain("Disadvantage: Heavily encumbered");
  });

  it("reaches a saving throw the same way", () => {
    expect(saveRollMode({ creature: { conditions: [], burden: "heavily_encumbered" }, ability: "dex", ruleset: "2014" }).mode).toBe("disadvantage");
    expect(saveRollMode({ creature: { conditions: [] }, ability: "dex", ruleset: "2014" }).mode).toBe("normal");
  });

  it("has no effect for an unencumbered character", () => {
    expect(encumbranceEffects("unencumbered")).toEqual([]);
  });
});
