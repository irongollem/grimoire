import { describe, expect, it } from "vitest";
import type { ActiveEffect } from "../types/party.types.ts";
import { situational } from "../systems/dnd5e/engine/situation.ts";
import { dmRulingsOf, rulingNote, rulingPreview } from "./dmRulings.ts";

const entry = (over: Partial<ActiveEffect> = {}): ActiveEffect => ({
  id: "e1",
  label: "DM's ruling",
  spell_id: null,
  by_member: null,
  ends: "next_roll",
  effects: [{ kind: "d20_mode", test: { roll: "any" }, mode: "advantage" }],
  source: "dm",
  reason: "High ground on the cart",
  ...over,
});

describe("dmRulingsOf", () => {
  // Bug caught: a spell's own advantage (Bless-like) listed as the DM's ruling, so the DM could remove or the player read it as theirs.
  it("returns only the DM's entries, with mode, ends and reason", () => {
    const spell = entry({ id: "s1", source: null, label: "Foresight" });
    expect(dmRulingsOf({ active_effects: [spell, entry()] })).toEqual([{ id: "e1", mode: "advantage", ends: "next_roll", reason: "High ground on the cart" }]);
  });

  it("is empty for a member with nothing, and treats a blank reason as none", () => {
    expect(dmRulingsOf({})).toEqual([]);
    expect(dmRulingsOf({ active_effects: null })).toEqual([]);
    expect(dmRulingsOf({ active_effects: [entry({ reason: "  " })] })[0].reason).toBeNull();
  });

  // Bug caught: an entry whose effect does not read throwing, or showing a ruling with no mode.
  it("leaves out an entry whose effect is not a mode", () => {
    expect(dmRulingsOf({ active_effects: [entry({ effects: [{ kind: "nonsense" }] }), entry({ effects: "garbage" })] })).toEqual([]);
  });

  it("reads disadvantage until dismissed", () => {
    const r = dmRulingsOf({ active_effects: [entry({ ends: "dismissed", effects: [{ kind: "d20_mode", test: { roll: "any" }, mode: "disadvantage" }] })] });
    expect(r[0]).toMatchObject({ mode: "disadvantage", ends: "dismissed" });
  });
});

describe("rulingNote", () => {
  // Bug caught: the reason dropped, or an empty pair of parentheses when there is none.
  it("names the mode, how long it lasts, and the reason only when there is one", () => {
    expect(rulingNote({ mode: "advantage", ends: "next_roll", reason: "High ground on the cart" })).toBe("Your DM gave you advantage on your next roll (High ground on the cart).");
    expect(rulingNote({ mode: "disadvantage", ends: "dismissed", reason: null })).toBe("Your DM gave you disadvantage until they remove it.");
  });
});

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
