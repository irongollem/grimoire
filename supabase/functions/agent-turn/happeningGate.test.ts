import { describe, expect, it, vi } from "vitest";
import { HAPPENING_JUDGE_LIMIT_MS, happeningCheckFor, teachCheckFor } from "./happeningGate";
import type { JudgeResult } from "../_shared/typesafe";

const TEXT = "Wren holds out a coin. She remembers the debt.";
const dropsSecond = async (): Promise<JudgeResult> => ({ model: "jev-1", inputTokens: 1, answers: { p0: { type: "noul", noul: 0.9 }, p1: { type: "noul", noul: 0.1 } } });

describe("happeningCheckFor", () => {
  // Bug caught: with no judging key every speak call waits on a check that cannot run.
  it("offers no check without a judge", () => {
    expect(happeningCheckFor({ judge: null, secrets: async () => [] })).toBeUndefined();
  });

  it("tells the character what the judge kept", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const check = happeningCheckFor({ judge: dropsSecond, secrets: async () => [] })!;
    expect(await check(TEXT)).toBe("Wren holds out a coin.");
    // Bug caught: the narrator's words written into a log line.
    expect(JSON.stringify(warn.mock.calls)).not.toContain("debt");
    warn.mockRestore();
  });

  // Bug caught: a failing judge or secrets read leaving the character with nothing to answer.
  it("tells the text whole when the judge throws", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const check = happeningCheckFor({ judge: async () => { throw new Error("down"); }, secrets: async () => [] })!;
    expect(await check(TEXT)).toBe(TEXT);
    error.mockRestore();
  });

  // Bug caught: a slow judge holding the character's answer past the limit.
  it("tells the text whole when the judge is slower than the limit", async () => {
    vi.useFakeTimers();
    try {
      const check = happeningCheckFor({ judge: () => new Promise<JudgeResult>(() => {}), secrets: async () => [] })!;
      let told: string | null = null;
      void check(TEXT).then((t) => { told = t; });
      await vi.advanceTimersByTimeAsync(HAPPENING_JUDGE_LIMIT_MS - 1);
      expect(told).toBeNull();
      await vi.advanceTimersByTimeAsync(2);
      expect(told).toBe(TEXT);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("teachCheckFor (#1419 story 4a)", () => {
  const leaks = async (): Promise<JudgeResult> => ({ model: "jev-1", inputTokens: 1, answers: { leak_0_0: { type: "noul", noul: 0.99 } } });

  it("offers no check without a judge", () => {
    expect(teachCheckFor({ judge: null, secrets: async () => ["x"] })).toBeUndefined();
  });

  // Bug caught: the secret itself written into a log line, or a secret taught because the check was skipped.
  it("drops a teach that states a secret, logging a count and never the words", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const check = teachCheckFor({ judge: leaks, secrets: async () => ["The Baron poisoned the well"] })!;
    expect(await check("The Baron poisoned the well.")).toBeNull();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("Baron");
    warn.mockRestore();
  });

  it("teaches the text whole when the judge throws", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const check = teachCheckFor({ judge: async () => { throw new Error("down"); }, secrets: async () => ["x"] })!;
    expect(await check("A fact.")).toBe("A fact.");
    error.mockRestore();
  });
});
