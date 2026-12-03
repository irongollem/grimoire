import { describe, expect, it, vi } from "vitest";
import { HAPPENING_JUDGE_LIMIT_MS, happeningCheckFor } from "./happeningGate";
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
