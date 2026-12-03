import { describe, expect, it, vi } from "vitest";
import type { JudgeResult } from "../typesafe";
import { chooseRoles, ROLE_MIN, roleName, roleRequest, rolesFrom, type StatlessPerson } from "./defaultProfile";

// The rule (maintainer, 3 Dec 2026): a person with no stat block fights as the SRD person that fits them, and as a
// Commoner when nothing fits or their record says nothing.

const raider: StatlessPerson = { id: "a", name: "Grik", occupation: "raider", about: "Robs travellers on the north road." };
const blank: StatlessPerson = { id: "b", name: "Somebody", occupation: null, about: "  " };
const novice: StatlessPerson = { id: "c", name: "Ilse", occupation: "temple novice", about: "" };

const answered = (answers: Record<string, { choice: string; confidence: number }>): JudgeResult => ({
  model: "jev-1",
  inputTokens: 0,
  answers: Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, { type: "choice", ...a, probabilities: { [a.choice]: a.confidence } }])),
});

describe("roleRequest", () => {
  // Bug: a blank record sent to the judge, which then guesses a role from a name alone.
  it("asks nothing about a person whose record says nothing", () => {
    expect(roleRequest([blank])).toBeNull();
    expect(Object.keys(roleRequest([blank, raider])!.questions)).toEqual(["role0"]);
  });
});

describe("rolesFrom", () => {
  // Bug: answers matched to people by position in the full list, so the person after a blank one got the wrong role.
  it("matches each answer to the person it was asked about, skipping the blank record", () => {
    const result = answered({ role0: { choice: "bandit", confidence: 0.9 }, role1: { choice: "acolyte", confidence: 0.9 } });
    expect(rolesFrom([raider, blank, novice], result)).toEqual(["bandit", "commoner", "acolyte"]);
  });

  // ROLE_MIN is the line under every right answer measured; an unsure guess is a Commoner.
  it.each([
    [ROLE_MIN, "bandit"],
    [ROLE_MIN - 0.01, "commoner"],
  ])("at confidence %s the raider fights as %s", (confidence, role) => {
    expect(rolesFrom([raider], answered({ role0: { choice: "bandit", confidence } }))).toEqual([role]);
  });

  it.each([
    ["no answer at all", null],
    ["a missing answer", answered({})],
    ["a role that is not on the list", answered({ role0: { choice: "dragon", confidence: 0.99 } })],
  ])("%s makes a Commoner", (_, result) => {
    expect(rolesFrom([raider], result)).toEqual(["commoner"]);
  });
});

describe("roleName", () => {
  // SRD 5.2 renamed the Thug to Tough and has no Veteran; the 2014 library keeps the old names.
  it("names the role as the campaign's edition of the library does", () => {
    expect([roleName("thug", "2014"), roleName("thug", "2024")]).toEqual(["Thug", "Tough"]);
    expect(roleName("veteran", "2024")).toBe("Warrior Infantry");
    expect(roleName("dragon", "2014")).toBe("Commoner");
  });
});

describe("chooseRoles", () => {
  // Bug: a fight that never starts because the judge is slow; the start must not wait past the limit.
  it("makes everyone a Commoner when the judge is slower than the limit", async () => {
    vi.useFakeTimers();
    try {
      const judge = () => new Promise<JudgeResult>(() => {});
      const roles = chooseRoles({ people: [raider], judge, limitMs: 100 });
      await vi.advanceTimersByTimeAsync(100);
      expect(await roles).toEqual(["commoner"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("makes everyone a Commoner when the judge fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const judge = (): Promise<JudgeResult> => Promise.reject(new Error("down"));
    expect(await chooseRoles({ people: [raider], judge, limitMs: 1000 })).toEqual(["commoner"]);
    warn.mockRestore();
  });

  it("takes the judge's role when it answers in time", async () => {
    const judge = async () => answered({ role0: { choice: "bandit", confidence: 0.9 } });
    expect(await chooseRoles({ people: [raider], judge, limitMs: 1000 })).toEqual(["bandit"]);
  });
});
