import { describe, expect, it } from "vitest";
import { playedInBody, validateShotRules, type RuleShot } from "./shotRules";

const shot = (id: string, over: Partial<RuleShot> = {}): RuleShot => ({ id, narration: "", ...over });

describe("playedInBody", () => {
  it("leaves out a hook-only shot and a split-only shot, so neither plays on its own", () => {
    expect(playedInBody(shot("a"))).toBe(true);
    expect(playedInBody(shot("a", { hookOnly: true }))).toBe(false);
    expect(playedInBody(shot("a", { splitOnly: true }))).toBe(false);
  });
});

describe("validateShotRules", () => {
  it("a split on a YouTube video is an error: its frame is landscape", () => {
    const shots = [shot("a", { split: { with: "b" } }), shot("b", { splitOnly: true })];
    expect(() => validateShotRules(shots, "youtube")).toThrow(/Reels/);
    expect(() => validateShotRules(shots, undefined)).not.toThrow();
  });
  it("a split with a shot that does not exist is an error", () => {
    expect(() => validateShotRules([shot("a", { split: { with: "zzz" } })], "reel")).toThrow(/zzz/);
  });
  it("a split-only shot nobody pairs with is an error: it would vanish from the video", () => {
    expect(() => validateShotRules([shot("a"), shot("b", { splitOnly: true })], "reel")).toThrow(/no shot is split with it/);
  });
  it("a shot split with a shot that is itself split is an error", () => {
    const shots = [shot("a", { split: { with: "b" } }), shot("b", { split: { with: "c" } }), shot("c")];
    expect(() => validateShotRules(shots, "reel")).toThrow(/itself split/);
  });
  it("a shot split with itself is an error", () => {
    expect(() => validateShotRules([shot("a", { split: { with: "a" } })], "reel")).toThrow(/itself/);
  });
  it("the hook may not name a shot that is half of a split", () => {
    const shots = [shot("a", { split: { with: "b" } }), shot("b", { splitOnly: true })];
    expect(() => validateShotRules(shots, "reel", "a")).toThrow(/hook/);
    expect(() => validateShotRules(shots, "reel", "b")).toThrow(/hook/);
  });
  it("a pop whose word is not in the narration is an error", () => {
    expect(() => validateShotRules([shot("a", { narration: "hello there", pops: [{ word: "goodbye" }] })], "reel")).toThrow(/not in the narration/);
  });
  it("pops on a YouTube video are an error", () => {
    expect(() => validateShotRules([shot("a", { narration: "hello", pops: [{ word: "hello" }] })], "youtube")).toThrow(/Reels/);
  });
});
