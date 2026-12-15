import { describe, expect, it } from "vitest";
import { isTestRun, sheetAsFought } from "./testRun";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";

describe("isTestRun (#1437)", () => {
  it.each([
    ["started with no session", { started_at: "2026-01-01", session_id: null }, true],
    ["shared with a session", { started_at: "2026-01-01", session_id: "s1" }, false],
    // The AI table begins with `start_combat` and never sets started_at; it must keep writing.
    ["the AI table's fight", { started_at: null, session_id: null }, false],
    // A read that did not select session_id must not silence a real fight.
    ["a row read without session_id", { started_at: "2026-01-01" }, false],
  ])("%s", (_name, fight, expected) => {
    expect(isTestRun(fight)).toBe(expected);
  });
});

describe("sheetAsFought", () => {
  const sheet = { id: "m1", current_hp: 20, temp_hp: 5, conditions: [] } as unknown as PartyMember;
  const hero = (over: Partial<RunCombatant>) =>
    ({ type: "player", party_member_id: "m1", hp: 0, conditions: [], death_saves: { successes: 1, failures: 2 }, ...over }) as RunCombatant;

  // Bug caught: a downed hero's zero read as "no value", or spent temp HP read off the untouched sheet.
  it("takes what the fight changes from the hero's own combatant", () => {
    expect(sheetAsFought(sheet, [hero({})])).toMatchObject({ current_hp: 0, temp_hp: 0, death_save_successes: 1, death_save_failures: 2 });
  });

  it.each([
    ["another hero's combatant", hero({ party_member_id: "m2" })],
    ["a companion that carries the owner's id", hero({ type: "companion" } as never)],
  ])("leaves the sheet alone for %s", (_name, combatant) => {
    expect(sheetAsFought(sheet, [combatant])).toBe(sheet);
  });
});
