import { describe, expect, it } from "vitest";
import type { FightEffectOnCombatant } from "@/types/encounter.types";
import { fightEffectChips } from "./fightEffectChips";

const fx = (over: Partial<FightEffectOnCombatant>): FightEffectOnCombatant => ({ id: "p1", label: "Cave-in", shown: true, effects: [], ...over });

describe("fightEffectChips", () => {
  it("shows a named effect to everyone", () => {
    expect(fightEffectChips({ fight_effects: [fx({})] }, false)).toEqual([{ id: "p1", label: "Cave-in" }]);
  });

  // Bug caught: an event the players may not read still showed its name on someone else's row.
  it("hides an unnamed or hidden effect from other creatures' rows", () => {
    expect(fightEffectChips({ fight_effects: [fx({ shown: false })] }, false)).toEqual([]);
    expect(fightEffectChips({ fight_effects: [fx({ label: "" })] }, false)).toEqual([]);
  });

  // Bug caught: the player never learned something was on their own character when the event's name was hidden.
  it("tells a player something is on their own character without naming it", () => {
    expect(fightEffectChips({ fight_effects: [fx({ shown: false, label: "Secret curse" })] }, true)).toEqual([{ id: "p1", label: "Something in this fight" }]);
    expect(fightEffectChips({ fight_effects: [fx({ label: "" })] }, true)[0].label).toBe("Something in this fight");
  });

  it("is empty for a combatant with no effects", () => {
    expect(fightEffectChips({}, true)).toEqual([]);
  });
});
