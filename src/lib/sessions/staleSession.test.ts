import { describe, expect, it } from "vitest";
import { isStaleSession, runningSinceLabel, STALE_SESSION_HOURS } from "./staleSession";

const START = "2026-11-01T19:00:00.000Z";
const HOUR = 60 * 60 * 1000;

describe("isStaleSession", () => {
  // Bug: an off-by-one at the threshold either nags a session that is exactly at the limit or lets an old one pass.
  it("is stale only after the threshold, not at it", () => {
    const t = Date.parse(START);
    expect(isStaleSession(START, t + STALE_SESSION_HOURS * HOUR - 1)).toBe(false);
    expect(isStaleSession(START, t + STALE_SESSION_HOURS * HOUR)).toBe(false);
    expect(isStaleSession(START, t + STALE_SESSION_HOURS * HOUR + 1)).toBe(true);
  });

  it("is never stale without a readable start", () => {
    expect(isStaleSession(null)).toBe(false);
    expect(isStaleSession("whenever")).toBe(false);
  });
});

describe("runningSinceLabel", () => {
  it("names the day and the clock", () => {
    expect(runningSinceLabel(START)).toMatch(/^Running since \w{3} \d{2}:\d{2}$/);
  });
});
