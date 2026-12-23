import { describe, expect, it } from "vitest";
import { growthAt, landFounded } from "@/mapwright/lib/place/landYear";

describe("landFounded", () => {
  it.each([
    ["the place's own start", 1492, 1200, 1200],
    ["a start after today, held to today", 1492, 1600, 1492],
    ["a thousand years back", 1492, null, 492],
    ["no earlier than year 1", 600, null, 1],
    ["year 1 from the hundredth year behind today", 101, null, 1],
    ["a thousand years back in a young calendar", 100, null, -900],
    ["a thousand years back at the calendar's first year", 1, null, -999],
    ["a young calendar's own start year", 5, 3, 3],
    ["back from a year before 1", -50, null, -1050],
    ["a start of year 0", 1492, 0, 0],
    ["a start too far back to slide over", 1492, -2_000_000_000, -1_000_000],
  ] as const)("founds a land at %s", (_what, today, eraStart, expected) => {
    expect(landFounded(today, eraStart)).toBe(expected);
  });
});

describe("growthAt", () => {
  it.each([
    ["no year", null, 1000, 1],
    ["today", 1500, 1000, 1],
    ["after today", 1600, 1000, 1],
    ["halfway", 1250, 1000, 0.5],
    ["the founding", 1000, 1000, 0],
    ["before the founding", 900, 1000, 0],
  ] as const)("grows a land for %s", (_what, year, founded, expected) => {
    expect(growthAt(year, founded, 1500)).toBe(expected);
  });

  it("is fully grown when founded today (bug: a division by zero blanks the land)", () => {
    expect(growthAt(1400, 1500, 1500)).toBe(1);
  });
});
