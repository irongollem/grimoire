import { describe, expect, it } from "vitest";
import { getCalendarAdapter } from "@/settings/index";
import { campaignDateLabel, formatGameDate } from "./gameDate";

const months = [{ num: 1, name: "Hammer" }, { num: 5, name: "Mirtul" }];

describe("formatGameDate", () => {
  it("formats day, month name, year and epoch", () => {
    expect(formatGameDate({ id: "x", epochName: "DR", months }, 1492, 5, 14)).toBe("14 Mirtul 1492 DR");
  });
  it("omits an empty epoch", () => {
    expect(formatGameDate({ id: "x", epochName: "", months }, 1492, 1, 2)).toBe("2 Hammer 1492");
  });
  it("omits an unknown month", () => {
    expect(formatGameDate({ id: "x", epochName: "DR", months }, 1492, 9, 2)).toBe("2 1492 DR");
  });
});

describe("campaignDateLabel", () => {
  it("is null for a campaign with no calendar, which once printed 'Month 1 1, 1' to players", () => {
    expect(campaignDateLabel(getCalendarAdapter(null), 1, 1, 1)).toBeNull();
  });

  it("prints a chosen calendar's date even at its first day, so unset is never read off the numbers", () => {
    expect(campaignDateLabel(getCalendarAdapter("faerun"), 1, 1, 1)).toBe("1 Hammer 1 DR");
  });
});
