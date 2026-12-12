import { describe, expect, it } from "vitest";
import { disadvantageNote, imposesDisadvantage, modesCancelOut } from "@/rules/rollModeNotes";
import { situational } from "@/systems/dnd5e/engine/situation";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";

const ATTACKS_AND_CHECKS = ["attack rolls", "ability checks"] as const;

describe("disadvantageNote", () => {
  it("is empty with no conditions", () => {
    expect(disadvantageNote([], "2014", ATTACKS_AND_CHECKS)).toBe("");
  });

  it("names a condition and what it affects", () => {
    expect(disadvantageNote([{ name: "Poisoned" }], "2024", ATTACKS_AND_CHECKS)).toBe(
      "Poisoned: disadvantage on attack rolls and ability checks.",
    );
  });

  // app convention: notes group conditions sharing an effect.
  it("groups conditions with the same effect and splits different ones", () => {
    expect(disadvantageNote([{ name: "Poisoned" }, { name: "Frightened" }, { name: "Blinded" }], "2024", ATTACKS_AND_CHECKS)).toBe(
      "Poisoned and Frightened: disadvantage on attack rolls and ability checks. Blinded: disadvantage on attack rolls.",
    );
  });

  it("limits the sentence to the rolls the surface shows", () => {
    expect(disadvantageNote([{ name: "Blinded" }], "2024", ["ability checks"])).toBe("");
    expect(disadvantageNote([{ name: "Poisoned" }], "2024", ["ability checks"])).toBe(
      "Poisoned: disadvantage on ability checks.",
    );
  });

  // PHB 2014 "Exhaustion": level 1 is disadvantage on ability checks, level 3 adds attack rolls and saves.
  // 2024 PHB "Exhaustion": a flat penalty to D20 Tests, no disadvantage.
  // PHB 2014 "Restrained": disadvantage on Dexterity saving throws.
  it("names Restrained for Dexterity saving throws only when the surface shows them", () => {
    expect(disadvantageNote([{ name: "Restrained" }], "2024", ["Dexterity saving throws"])).toBe(
      "Restrained: disadvantage on Dexterity saving throws.",
    );
    expect(disadvantageNote([{ name: "Restrained" }], "2024", ["ability checks"])).toBe("");
  });

  it("reads 2014 exhaustion as disadvantage, and 2024 as none", () => {
    expect(disadvantageNote([{ name: "Exhaustion", level: 1 }], "2014", ["ability checks"])).toBe(
      "Exhaustion 1: disadvantage on ability checks.",
    );
    expect(disadvantageNote([{ name: "Exhaustion", level: 3 }], "2014", ["attack rolls", "ability checks"])).toBe(
      "Exhaustion 3: disadvantage on attack rolls and ability checks.",
    );
    expect(disadvantageNote([{ name: "Exhaustion", level: 3 }], "2024", ATTACKS_AND_CHECKS)).toBe("");
  });
});

describe("disadvantageNote from the engine's effects", () => {
  const held = (id: string, name: string, effect: PassiveEffect): EngineFeature[] => [{ feature: { id, name }, mechanics: { passive: [effect] } }];
  const sunlight = held("ss", "Sunlight Sensitivity", { kind: "d20_mode", test: { roll: "attack" }, mode: "disadvantage" });

  // Bug: a feature that imposes disadvantage was invisible to the note, because only a hard-coded list of conditions was read.
  it("names a feature that imposes disadvantage beside the conditions that do", () => {
    expect(disadvantageNote({ conditions: [{ name: "Poisoned" }], features: sunlight }, "2024", ATTACKS_AND_CHECKS)).toBe(
      "Sunlight Sensitivity: disadvantage on attack rolls. Poisoned: disadvantage on attack rolls and ability checks.",
    );
  });

  // Bug: an effect narrower than a kind of roll (Perception checks only) was worded as all ability checks.
  it("leaves out an effect narrower than a kind of roll, and one that points at attackers", () => {
    const narrow = held("n", "Dim Eyes", { kind: "d20_mode", test: { roll: "check", skills: ["perception"] }, mode: "disadvantage" });
    expect(disadvantageNote({ conditions: [], features: narrow }, "2024", ATTACKS_AND_CHECKS)).toBe("");
    expect(disadvantageNote([{ name: "Stunned" }], "2024", ATTACKS_AND_CHECKS)).toBe("");
  });

  it("still takes a bare list of conditions", () => {
    expect(disadvantageNote([{ name: "Frightened" }], "2014", ["ability checks"])).toBe("Frightened: disadvantage on ability checks.");
  });
});

describe("whether advantage meets disadvantage", () => {
  // Bug caught: the Roll with row claiming "they cancel out" for a disadvantage that does not touch the rolls it shows.
  it("sees a disadvantage source only on the kinds of roll shown", () => {
    expect(imposesDisadvantage([{ name: "Poisoned" }], "2024", ["ability checks"])).toBe(true);
    expect(imposesDisadvantage([{ name: "Restrained" }], "2024", ["ability checks"])).toBe(false);
    expect(imposesDisadvantage([{ name: "Frightened" }], "2014", ["saving throws"])).toBe(false);
    expect(imposesDisadvantage([], "2024", ["ability checks"])).toBe(false);
  });

  // Bug caught: two advantages, or a lone disadvantage, announced as cancelling out.
  it("cancels out only when both directions are present", () => {
    expect(modesCancelOut(["advantage", "disadvantage"])).toBe(true);
    expect(modesCancelOut(["advantage", "advantage", null, "disadvantage"])).toBe(true);
    expect(modesCancelOut(["advantage", "advantage"])).toBe(false);
    expect(modesCancelOut(["disadvantage", undefined])).toBe(false);
  });
});

describe("a DM's ruling in the notes (#1437 t11)", () => {
  // The control names a ruling in its own sentence ("Your DM gave you disadvantage on your next roll"). Bug caught: the same
  // ruling also worded as a condition ("DM's ruling (Mud): disadvantage on attack rolls, ..."), so the player read it twice.
  it("leaves a DM's ruling to its own sentence", () => {
    const ruling = situational("r1", "DM's ruling (Mud)", "disadvantage", { roll: "any" }, "dm");
    const creature = { conditions: [], rules: [ruling] };
    expect(disadvantageNote(creature, "2014", ["ability checks"])).toBe("");
    expect(imposesDisadvantage(creature, "2014", ["ability checks"])).toBe(false);
  });
});
