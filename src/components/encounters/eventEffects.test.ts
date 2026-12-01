import { describe, expect, it } from "vitest";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import { describeEffectAction, draftOfEffect, effectActionOf, eventEffectsError } from "./eventEffects";

const prone = { kind: "condition", name: "Prone" } as PassiveEffect;

describe("describeEffectAction", () => {
  // Bug caught: the summary named the rules but not who they land on or the save that guards them, so two events read alike.
  it("reads who, the save, then the rules", () => {
    expect(describeEffectAction({ type: "effect", targets: "everyone", save: { ability: "dex", dc: 13 }, effects: [prone] })).toBe("everyone, DC 13 Dexterity save, Prone");
  });

  // Bug caught: a save-less event printed an empty "DC  save" part.
  it("leaves the save out when there is none", () => {
    expect(describeEffectAction({ type: "effect", targets: "party", save: null, effects: [prone] })).toBe("the party, Prone");
  });
});

describe("effectActionOf", () => {
  // Bug caught: "No save" still stored a save with the stale DC, so a plain event asked the players for a roll.
  it("stores no save when none is chosen, whatever the DC field still holds", () => {
    const action = effectActionOf({ targets: "enemies", saveAbility: "", saveDc: 17, effects: [prone] });
    expect(action.save).toBeNull();
  });

  it("round-trips through the editor's draft", () => {
    const action = effectActionOf({ targets: "party", saveAbility: "wis", saveDc: 15, effects: [prone] });
    expect(effectActionOf(draftOfEffect(action))).toEqual(action);
  });
});

describe("eventEffectsError", () => {
  // Bug caught: an event with no rules saved fine and then did nothing when applied.
  it("refuses an event with nothing on it", () => {
    expect(eventEffectsError("Cave-in", [])).toMatch(/at least one rule/i);
  });

  // Bug caught: a half-filled effect was saved and read back as "left out", so the event silently did nothing.
  it("names the event and what is unfinished, as the strict parser reads it", () => {
    const unfinished = { kind: "condition", name: "" } as PassiveEffect;
    expect(eventEffectsError("Cave-in", [unfinished])).toMatch(/^"Cave-in" has an effect that is not finished: effects\[0\]/);
  });

  it("accepts a finished rule", () => {
    expect(eventEffectsError("Cave-in", [prone])).toBeNull();
  });
});
