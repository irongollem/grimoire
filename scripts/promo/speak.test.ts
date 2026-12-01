import { describe, expect, it } from "vitest";
import { clipName, spentSince, spoken } from "./speak";

describe("what a line costs", () => {
  it("counts the cue, which the service bills with the words", () => {
    expect(spoken("narrator", "You all meet in a tavern.")).toBe("[an old storyteller by the fire, warm and unhurried] You all meet in a tavern.");
    expect(spoken("ooru", "Hoo.")).toBe("Hoo.");
  });
  it("refuses a voice it does not know rather than speak in another", () => {
    expect(() => spoken("crumble", "Onward.")).toThrow(/No voice/);
  });
  it("counts only what was spent under this proposal", () => {
    const row = (at: string, chars: number) => ({ at, chars, voice: "narrator", text: "", file: "" });
    expect(spentSince([row("2026-11-30T10:00:00Z", 900), row("2026-12-01T10:00:00Z", 78), row("2026-12-02T10:00:00Z", 20)], "2026-12-01")).toBe(98);
  });
});

describe("the kept clip", () => {
  it("is the same file for the same line, so it is never paid for twice, and another for a new take, voice or word", () => {
    const a = clipName("m", "narrator", "x", 1);
    expect(clipName("m", "narrator", "x", 1)).toBe(a);
    expect(new Set([a, clipName("m", "narrator", "x", 2), clipName("m", "ooru", "x", 1), clipName("m", "narrator", "y", 1), clipName("n", "narrator", "x", 1)]).size).toBe(5);
  });
});
