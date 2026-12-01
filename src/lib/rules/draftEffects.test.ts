import { describe, expect, it } from "vitest";
import { passiveEffectsFromDraft } from "./draftEffects";

describe("passiveEffectsFromDraft", () => {
  // Bug caught: the generator's speed penalty stored as a positive number, which speeds a creature up.
  it("makes a speed penalty a flat loss on every movement, whichever way the number was signed", () => {
    const loss = [{ kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: -10 }] }];
    expect(passiveEffectsFromDraft([{ type: "speed", value: 10 }])).toEqual(loss);
    expect(passiveEffectsFromDraft([{ type: "speed", value: -10 }])).toEqual(loss);
    expect(passiveEffectsFromDraft([{ type: "speed", value: 0 }])).toEqual([]);
  });

  // Bug caught: a blank scope made "disadvantage on STR checks" apply to nothing, or a stray word apply to everything it did not name.
  it("limits a disadvantage to the abilities its scope names and to all when it names none", () => {
    expect(passiveEffectsFromDraft([{ type: "disadvantage_checks", scope: "STR, dex luck" }])).toEqual([
      { kind: "d20_mode", mode: "disadvantage", test: { roll: "check", abilities: ["str", "dex"] } },
    ]);
    expect(passiveEffectsFromDraft([{ type: "disadvantage_saves" }])).toEqual([{ kind: "d20_mode", mode: "disadvantage", test: { roll: "save" } }]);
  });

  it("makes exhaustion a condition from level 1 to 6 and nothing outside it", () => {
    expect(passiveEffectsFromDraft([{ type: "exhaustion", value: 3 }])).toEqual([{ kind: "condition", name: "Exhaustion", level: 3 }]);
    expect(passiveEffectsFromDraft([{ type: "exhaustion", value: 7 }, { type: "exhaustion", value: 0 }])).toEqual([]);
  });

  // Bug caught: a save with no base DC read as DC 0, which nobody ever fails.
  it("makes a save a prompted long-rest save with a base of 10 and the tracker added only when asked", () => {
    expect(passiveEffectsFromDraft([{ type: "save", ability: "CON" }])).toEqual([
      { kind: "prompt_save", trigger: "long_rest", ability: "con", on_fail: [], dc: [{ kind: "flat", value: 10 }] },
    ]);
    expect(passiveEffectsFromDraft([{ type: "save", ability: "con", dcBase: 12, dcAddTracker: true }])[0]).toMatchObject({ dc: [{ kind: "flat", value: 12 }, { kind: "tracker" }] });
    expect(passiveEffectsFromDraft([{ type: "save", ability: "luck" }])).toEqual([]);
  });

  // Bug caught: the words a DM wrote beside an effect vanished when the effect became a number.
  it("keeps the label as a note beside any effect that is not itself a note, and a blank label as nothing", () => {
    expect(passiveEffectsFromDraft([{ type: "exhaustion", value: 1, label: "Weary" }, { type: "note", label: "Cold bites" }, { type: "note", label: "  " }])).toEqual([
      { kind: "condition", name: "Exhaustion", level: 1 },
      { kind: "note", text: "Weary" },
      { kind: "note", text: "Cold bites" },
    ]);
  });

  it("leaves out a type the engine has no word for", () => {
    expect(passiveEffectsFromDraft([{ type: "bogus" }])).toEqual([]);
  });
});
