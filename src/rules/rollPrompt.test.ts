import { describe, expect, it } from "vitest";
import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";
import { askD20 } from "../systems/dnd5e/engine/resolve.ts";
import { pickedModes } from "../systems/dnd5e/engine/situation.ts";
import { d20Subject, type D20Creature } from "./d20.ts";
import { rollPromptArgs } from "./rollPrompt.ts";

const creature = (passive: PassiveEffect[], conditions: string[] = []): D20Creature => ({
  conditions: conditions.map((name) => ({ name })),
  features: [{ feature: { id: "f1", name: "Brave" }, mechanics: { passive } }],
  proficiencyBonus: 3,
});

describe("rollPromptArgs", () => {
  // Bug caught: a decided mode handed on, so a roll already cancelled to straight was tipped over by the player's pick.
  it("hands every advantage and disadvantage on undecided", () => {
    const c = creature([], ["Poisoned"]);
    const answer = askD20(d20Subject(c), { ruleset: "2014", test: { roll: "attack" }, situation: pickedModes({ dm: "advantage" }) });
    expect(answer.mode).toBe("normal");
    expect(rollPromptArgs(answer, c).modes.sort()).toEqual(["advantage", "disadvantage"]);
  });

  // Bug caught: a bare "Poisoned" in the prompt, which does not say what it does to the roll.
  it("names a source by what it gives", () => {
    const c = creature([], ["Poisoned"]);
    expect(rollPromptArgs(askD20(d20Subject(c), { ruleset: "2014", test: { roll: "attack" } }), c).reasons).toEqual(["Disadvantage: Poisoned"]);
  });

  // Bug caught: an effect the app cannot judge applied by itself, or was never shown to the player.
  it("offers what the roll could not answer, worded with what it waits on", () => {
    const c = creature([{ kind: "d20_mode", test: { roll: "save", against: ["frightened"] }, mode: "advantage" }]);
    const args = rollPromptArgs(askD20(d20Subject(c), { ruleset: "2014", test: { roll: "save", ability: "wis" } }), c);
    expect(args.modes).toEqual([]);
    expect(args.offers).toEqual([expect.objectContaining({ label: "Brave: advantage against frightened", mode: "advantage" })]);
  });

  // Bug caught: an offered bonus that scales with the creature priced at the neutral 0.
  it("prices an offered bonus for this creature, and leaves out one that adds nothing", () => {
    const test = { roll: "save", against: ["poison"] } as const;
    const c = creature([
      { kind: "d20_bonus", test: { ...test, against: ["poison"] }, add: [{ kind: "proficiency" }], dice: "1d4" },
      { kind: "d20_bonus", test: { ...test, against: ["poison"] }, add: [{ kind: "flat", value: 0 }] },
    ]);
    const args = rollPromptArgs(askD20(d20Subject(c), { ruleset: "2014", test: { roll: "save", ability: "con" } }), c);
    expect(args.offers).toEqual([expect.objectContaining({ label: "Brave: +3 +1d4 against poison", modifier: 3, dice: "1d4" })]);
  });

  it("carries the floor and the dice of effects that apply", () => {
    const c = creature([
      { kind: "d20_floor", test: { roll: "check" }, min_die: 10 },
      { kind: "d20_bonus", test: { roll: "check" }, add: [], dice: "1d4" },
    ]);
    const args = rollPromptArgs(askD20(d20Subject(c), { ruleset: "2014", test: { roll: "check", ability: "dex" } }), c);
    expect(args).toMatchObject({ floor: 10, bonusDice: ["1d4"], offers: [] });
  });
});

describe("rollPromptArgs one-shots", () => {
  const once = { member: "m1", effect: "e1" };
  const answerWithRuling = () => {
    const c = creature([], ["Poisoned"]);
    const ruling = { effect: { kind: "d20_mode", test: { roll: "any" }, mode: "advantage" } as const, source: { kind: "dm" as const, id: "e1", label: "DM's ruling (High ground)", once } };
    return { c, answer: askD20(d20Subject(c), { ruleset: "2014", test: { roll: "attack" }, situation: [ruling] }) };
  };

  // Bug caught: a next-roll ruling left in `modes`, so it counted even when its claim was lost (spent on another roll).
  it("keeps a claim-bound source out of modes and reasons, and hands it on with its claim", () => {
    const { c, answer } = answerWithRuling();
    const args = rollPromptArgs(answer, c);
    expect(args.modes).toEqual(["disadvantage"]);
    expect(args.reasons).toEqual(["Disadvantage: Poisoned"]);
    expect(args.modeReasons).toEqual(["Disadvantage: Poisoned"]);
    expect(args.oneShots).toEqual([{ mode: "advantage", reason: "Advantage: DM's ruling (High ground)", claim: once }]);
  });

  // Bug caught: a bonus line ("Bless +1d4") stored with the mode lines, so the card's reasons listed what the breakdown already shows;
  // and every answer marked as the character's own, so a monster's roll in the DM's runner spent the pick made on that device.
  it("lists only the lines that decided the mode, and does not say whose roll it is", () => {
    const c = creature([{ kind: "d20_bonus", test: { roll: "attack" }, add: [], dice: "1d4" }], ["Poisoned"]);
    const args = rollPromptArgs(askD20(d20Subject(c), { ruleset: "2014", test: { roll: "attack" } }), c);
    expect(args.reasons).toContain("Brave +1d4");
    expect(args.modeReasons).toEqual(["Disadvantage: Poisoned"]);
    expect("ownRoll" in args).toBe(false);
  });

  it("has no one-shots when nothing is claim-bound", () => {
    const c = creature([], ["Poisoned"]);
    expect(rollPromptArgs(askD20(d20Subject(c), { ruleset: "2014", test: { roll: "attack" } }), c).oneShots).toEqual([]);
  });
});
