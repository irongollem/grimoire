import { describe, expect, it } from "vitest";
import { planPops, POP_LENGTH, validatePops, voicedSpans } from "./pops";

describe("validatePops", () => {
  it("a pop whose word the narration never says, with no `at`, is an error (it could not be timed)", () => {
    expect(() => validatePops("s", "Hand it to the table.", [{ word: "instantly" }])).toThrow(/not in the narration/);
  });
  it("the same word with an `at` is fine: the maintainer placed it", () => {
    expect(() => validatePops("s", "Hand it to the table.", [{ word: "instantly", at: 2 }])).not.toThrow();
  });
  it("matches a word despite case and punctuation around it", () => {
    expect(() => validatePops("s", "Hand it to the table.", [{ word: "TABLE" }])).not.toThrow();
  });
  it("a negative `at` is refused", () => {
    expect(() => validatePops("s", "x y", [{ word: "x", at: -1 }])).toThrow(/at of -1/);
  });
});

describe("voicedSpans", () => {
  const log = "silence_start: 0\nsilence_end: 0.4 | silence_duration: 0.4\nsilence_start: 2.0\nsilence_end: 2.5 | silence_duration: 0.5\nsilence_start: 4.0";
  it("returns what lies between the silences, including a trailing silence with no end", () => {
    expect(voicedSpans(log, 4.2)).toEqual([{ from: 0.4, to: 2.0 }, { from: 2.5, to: 4.0 }]);
  });
  it("a log with no silence is the whole take", () => {
    expect(voicedSpans("", 3)).toEqual([{ from: 0, to: 3 }]);
  });
  it("a take silent throughout still gets the whole take, not nothing to time against", () => {
    expect(voicedSpans("silence_start: 0", 3)).toEqual([{ from: 0, to: 3 }]);
  });
});

describe("planPops", () => {
  // 20 letters of narration over 2 s of voice, all voiced: a letter is 0.1 s.
  const base = { narration: "aaaaa bbbbb ccccc ddddd", voiced: [{ from: 0, to: 2 }], lead: 0.15, length: 5 };
  it("starts a pop where its word starts, in proportion to the letters before it, after the lead", () => {
    const { planned } = planPops({ ...base, pops: [{ word: "ccccc" }] });
    expect(planned[0].start).toBeCloseTo(0.15 + 1.0, 5);
    expect(planned[0].end - planned[0].start).toBeCloseTo(POP_LENGTH, 5);
  });
  it("skips the pause: with a gap in the voice the later word moves past it", () => {
    const { planned } = planPops({ ...base, voiced: [{ from: 0, to: 1 }, { from: 2, to: 3 }], pops: [{ word: "ccccc" }] });
    // Half the voiced time (1 s) is gone at the gap, so the third word starts at 2.0 in the take.
    expect(planned[0].start).toBeCloseTo(0.15 + 2.0, 5);
  });
  it("an explicit `at` wins over the narration", () => {
    expect(planPops({ ...base, pops: [{ word: "ddddd", at: 0.5 }] }).planned[0].start).toBe(0.5);
  });
  it("the same word twice takes its next mention, not the first again", () => {
    const { planned } = planPops({ ...base, narration: "aaaa bbbb aaaa bbbb", pops: [{ word: "aaaa" }, { word: "aaaa" }] });
    expect(planned[1].start - planned[0].start).toBeGreaterThan(0.5);
  });
  it("a pop is cut at the shot's end instead of running over the next shot", () => {
    const { planned } = planPops({ ...base, length: 1.5, pops: [{ word: "ccccc" }] });
    expect(planned[0].end).toBe(1.5);
  });
  it("a pop that starts after the shot ends is an error", () => {
    expect(() => planPops({ ...base, pops: [{ word: "ccccc", at: 9 }] })).toThrow(/after the shot ends/);
  });
  it("a pop is cut where the next one starts, so two never stack", () => {
    const { planned } = planPops({ ...base, pops: [{ word: "aaaaa", at: 1 }, { word: "bbbbb", at: 1.5 }] });
    expect(planned[0].end).toBe(1.5);
  });
  it("two pops a blink apart are an error, not a flicker", () => {
    expect(() => planPops({ ...base, pops: [{ word: "aaaaa", at: 1 }, { word: "bbbbb", at: 1.1 }] })).toThrow(/apart/);
  });
  it("with no voice take, pops with an `at` still place and the rest are named as skipped", () => {
    const r = planPops({ ...base, voiced: null, pops: [{ word: "aaaaa", at: 1 }, { word: "ccccc" }] });
    expect(r.planned.map((p) => p.word)).toEqual(["aaaaa"]);
    expect(r.skipped).toEqual(["ccccc"]);
  });
  it("keeps each pop's place in `pops` after sorting by time, so its card is found", () => {
    const { planned } = planPops({ ...base, pops: [{ word: "ddddd" }, { word: "aaaaa" }] });
    expect(planned.map((p) => p.index)).toEqual([1, 0]);
  });
});
