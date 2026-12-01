import { describe, expect, it } from "vitest";
import { availableSlotsForSpell, canCastWithSlot, slotShortName } from "@/rules/spellSlots";
import type { SpellSlotEntry } from "@/types/party.types";

const slot = (level: number, max: number, used: number): SpellSlotEntry => ({ level, max, used, pool: "spellcasting", recovery: "long" });

describe("spell slot eligibility", () => {
  // PHB 2014 "Casting at a Higher Level": a spell can be cast with any slot of its level or higher.
  it("allows a higher-level slot when base-level slots are exhausted", () => {
    const slots = [slot(1, 4, 4), slot(2, 2, 1)];
    expect(availableSlotsForSpell(1, slots)).toEqual([slot(2, 2, 1)]);
    expect(canCastWithSlot(1, slots)).toBe(true);
  });

  // PHB 2014 "Warlock" Pact Magic: all slots are the same level (the table's slot level).
  it("uses the actual Pact Slot level rather than inventing a base-level slot", () => {
    const pactSlots = [{ ...slot(3, 2, 0), pool: "pact" as const, recovery: "short" as const }];
    expect(availableSlotsForSpell(1, pactSlots)[0]?.level).toBe(3);
  });

  it("does not treat missing slot tracking as permission for a leveled cast", () => {
    expect(canCastWithSlot(1, [])).toBe(false);
    expect(canCastWithSlot(0, [])).toBe(true);
  });

  it("rejects slots below the spell level and exhausted higher slots", () => {
    const slots = [slot(1, 4, 0), slot(3, 2, 2)];
    expect(canCastWithSlot(2, slots)).toBe(false);
  });
});

// Bug: a Warlock multiclass showed two rows both named "2nd", so the player could not tell which one a short rest returns.
it("names the pool of a slot that is not Spellcasting's", () => {
  expect((["spellcasting", "pact", "temporary"] as const).map((pool) => slotShortName({ level: 2, pool }))).toEqual(["2nd", "Pact 2nd", "Created 2nd"]);
});
