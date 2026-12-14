import { describe, expect, it } from "vitest";
import { fromDateAndTime, toDateAndTime } from "./pickedDateTime";

describe("toDateAndTime", () => {
  // Fails on a UTC conversion (toISOString), which moves a late evening to the next day east of UTC and an early one back west of it.
  it("reads the local day and clock, zero-padded", () => {
    expect(toDateAndTime(new Date(2026, 0, 5, 9, 5))).toEqual({ date: "2026-01-05", time: "09:05" });
    expect(toDateAndTime(new Date(2026, 11, 31, 23, 59))).toEqual({ date: "2026-12-31", time: "23:59" });
  });
});

describe("fromDateAndTime", () => {
  it("round-trips a stored evening, with or without a time", () => {
    expect(toDateAndTime(fromDateAndTime("2026-11-19", "19:30:00"))).toEqual({ date: "2026-11-19", time: "19:30" });
    expect(toDateAndTime(fromDateAndTime("2026-11-19", null))).toEqual({ date: "2026-11-19", time: "00:00" });
  });
});
