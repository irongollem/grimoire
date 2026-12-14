import { describe, expect, it } from "vitest";
import { situational } from "../systems/dnd5e/engine/situation.ts";
import { rulingPreview } from "./dmRulingPreview.ts";

describe("rulingPreview", () => {
  const base = { name: "Bram", ruleset: "2014" as const };

  // PHB 2014 "Exhaustion" level 1: disadvantage on ability checks; "Advantage and Disadvantage": one of each is a straight roll.
  // Bug caught: the preview promising advantage to a character whose Exhaustion cancels it.
  it("says the roll is normal when the ruling meets a disadvantage, naming it", () => {
    const creature = { conditions: [{ name: "Exhaustion", level: 1 }] };
    expect(rulingPreview({ ...base, mode: "advantage", creature })).toBe("With Exhaustion 1's disadvantage, Bram's next check rolls normal.");
  });

  it("says the roll gets the ruling's mode when nothing opposes it", () => {
    expect(rulingPreview({ ...base, mode: "advantage", creature: { conditions: [] } })).toBe("Bram's next check rolls with advantage.");
    expect(rulingPreview({ ...base, mode: "disadvantage", creature: { conditions: [] } })).toBe("Bram's next check rolls with disadvantage.");
  });

  // Bug caught: a ruling that adds nothing presented as a change.
  it("says so when the character already has that mode", () => {
    expect(rulingPreview({ ...base, mode: "disadvantage", creature: { conditions: [{ name: "Poisoned" }] } })).toBe("Bram already has disadvantage on checks, so the ruling changes nothing.");
  });

  // A grant replaces the character's ruling (grant_roll_ruling keeps one per character). Bug caught: a standing disadvantage
  // ruling counted against the advantage that will replace it, so the preview said "rolls normal" for a roll that will have advantage.
  it("leaves out the ruling the grant replaces", () => {
    const standing = situational("e1", "DM's ruling", "disadvantage", { roll: "any" }, "dm");
    const creature = { conditions: [], rules: [standing] };
    expect(rulingPreview({ ...base, mode: "advantage", creature })).toBe("Bram's next check rolls with advantage.");
  });
});
