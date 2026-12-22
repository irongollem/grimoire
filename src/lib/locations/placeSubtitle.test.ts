import { describe, expect, it } from "vitest";
import { progressWords, subtitleTail } from "./placeSubtitle";

// Frame 28 reads "Room · explored, not cleared"; frame 18 reads "· 2 quests".
describe("progressWords", () => {
  it.each([
    [{ explored: true }, "explored, not cleared"],
    [{ explored: true, cleared: true }, "explored, cleared"],
    [{ explored: true, cleared: true, looted: true }, "explored, cleared, looted"],
    [{ explored: true, cleared: false }, "explored, not cleared"],
  ])("%j reads %s", (facts, words) => {
    expect(progressWords(facts)).toBe(words);
  });

  // Bug: an unexplored room labelled "not cleared", which claims the DM looked.
  it("says nothing for a room nobody has asserted anything about, and never 'not cleared' before it is explored", () => {
    expect(progressWords({})).toBe("");
    expect(progressWords({ explored: false })).toBe("");
  });
});

describe("subtitleTail", () => {
  const base = { levels: null, questCount: 0, interior: false, facts: {} };

  it("is empty for a plain place", () => {
    expect(subtitleTail(base)).toEqual([]);
  });

  // Bug: "1 quests" and a silent-at-zero rule that shows "0 quests".
  it("counts quests, singular at one and silent at zero", () => {
    expect(subtitleTail({ ...base, questCount: 1 })).toEqual(["1 quest"]);
    expect(subtitleTail({ ...base, questCount: 2 })).toEqual(["2 quests"]);
  });

  // Bug: every place's line carrying progress it does not show on the desk head.
  it("words progress only for a room", () => {
    const facts = { explored: true };
    expect(subtitleTail({ ...base, facts })).toEqual([]);
    expect(subtitleTail({ ...base, facts, interior: true })).toEqual(["explored, not cleared"]);
  });

  it("keeps levels first, then quests, then progress", () => {
    expect(subtitleTail({ levels: 3, questCount: 2, interior: true, facts: { explored: true } })).toEqual([
      "3 levels",
      "2 quests",
      "explored, not cleared",
    ]);
  });
});
