import { describe, expect, it } from "vitest";
import { emptyPlanDraft, planInsertFrom } from "./planDraft";

describe("planInsertFrom", () => {
  // Fails if a day-less draft is saved: the row would be a planned session with no evening.
  it("is null until a day is picked", () => {
    expect(planInsertFrom(emptyPlanDraft())).toBeNull();
  });

  it("turns the picked moment, hours and blank text into the row's columns", () => {
    const row = planInsertFrom({
      ...emptyPlanDraft(),
      when: new Date(2026, 11, 17, 19, 30),
      hours: 3.5,
      title: "  The Mere ",
      note: "   ",
      status: "confirmed",
      number: 12,
    });
    expect(row).toEqual({
      scheduled_on: "2026-12-17",
      scheduled_time: "19:30",
      schedule_status: "confirmed",
      title: "The Mere",
      number: 12,
      duration_minutes: 210,
      min_attendance: 1,
      schedule_note: null,
    });
  });

  // Fails if a cleared number input (NaN or "") is written as a number or 0.
  it("keeps an unset number null and never lets attendance fall below one", () => {
    const row = planInsertFrom({ ...emptyPlanDraft(), when: new Date(2026, 11, 17, 19, 0), number: Number.NaN, minAttendance: 0 });
    expect(row?.number).toBeNull();
    expect(row?.min_attendance).toBe(1);
  });
});
