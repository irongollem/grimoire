import { describe, expect, it } from "vitest";
import { upgradePartyMemberSpellSlots } from "./legacySpellSlots";

describe("upgradePartyMemberSpellSlots", () => {
  // Bug caught: the old list was passed on, and the insert was refused for a column the table no longer has.
  it("drops the stored list and keeps only what is spent, by pool and level", () => {
    const out: Record<string, unknown> = upgradePartyMemberSpellSlots({
      id: "pm",
      spell_slots: [
        { level: 1, max: 4, used: 2 },
        { level: 2, max: 3, used: 0 },
        { level: 3, max: 2, used: 1, pool: "pact" },
      ],
    });
    expect(out).toEqual({ id: "pm", spell_slots_used: { "spellcasting:1": 2, "pact:3": 1 }, temporary_spell_slots: {} });
    expect(out).not.toHaveProperty("spell_slots");
  });

  // Bug caught: a slot made by Flexible Casting came back as a plain pip, or lost its maximum (nothing else derives it).
  it("keeps a temporary slot's maximum, and what is spent of it", () => {
    const out: Record<string, unknown> = upgradePartyMemberSpellSlots({ id: "pm", spell_slots: [{ level: 2, max: 2, used: 1, pool: "temporary" }, { level: 3, max: 0, used: 0, pool: "temporary" }] });
    expect(out.temporary_spell_slots).toEqual({ "2": 2 });
    expect(out.spell_slots_used).toEqual({ "temporary:2": 1 });
  });

  // Bug caught: a retired feature slot became a Spellcasting pip the character could spend.
  it("drops the retired feature pool", () => {
    const out: Record<string, unknown> = upgradePartyMemberSpellSlots({ id: "pm", spell_slots: [{ level: 1, max: 1, used: 1, pool: "feature" }] });
    expect(out.spell_slots_used).toEqual({});
    expect(out.temporary_spell_slots).toEqual({});
  });

  // Bug caught: a file written since (with the new columns) had its spent slots overwritten by an empty translation.
  it("leaves the new columns of a current row alone, and still keeps the derived list out", () => {
    const out: Record<string, unknown> = upgradePartyMemberSpellSlots({ id: "pm", spell_slots: [], spell_slots_used: { "pact:2": 1 }, temporary_spell_slots: {} });
    expect(out).toEqual({ id: "pm", spell_slots_used: { "pact:2": 1 }, temporary_spell_slots: {} });
  });

  it("returns a row that never had the list as it is", () => {
    const row = { id: "pm", spell_slots_used: {} };
    expect(upgradePartyMemberSpellSlots(row)).toBe(row);
  });
});
