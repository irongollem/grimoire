import { describe, expect, it } from "vitest";
import type { SessionCadence } from "@/types/scheduling.types";
import type { SessionPlanRow } from "@/types/session.types";
import {
  absenceTally,
  countdownLabel,
  daysUntil,
  isHeld,
  isMissed,
  isPlanned,
  missedSessions,
  myRsvp,
  pickNextSession,
  renamedEveningInsert,
  renameWrite,
  restoreUpdate,
  rsvpTally,
  scheduledEvenings,
  sessionTimeRange,
  todaysScheduledSession,
} from "./sessionSchedule";

const p = (id: string, scheduled_on: string, schedule_status: SessionPlanRow["schedule_status"] = "confirmed", replaces_date: string | null = null) =>
  ({
    id,
    scheduled_on,
    schedule_status,
    replaces_date,
    scheduled_time: "19:00",
    duration_minutes: 180,
    min_attendance: null,
    schedule_note: null,
    number: null,
    played_on: null,
    started_at: null,
    ended_at: null,
    title: id,
  }) satisfies SessionPlanRow;

// Every Thursday from Monday 16 Nov 2026: the 19th, 26th, 3 Dec … (`cal 11 2026`).
const thursdays = {
  repeat: "weekly",
  every_weeks: 1,
  weekday: 4,
  week_of_month: null,
  starts_on: "2026-11-16",
  ends_on: null,
  start_time: "19:30:00",
  duration_minutes: 240,
  title: "Session",
  skipped_dates: [] as string[],
} as SessionCadence;

describe("pickNextSession", () => {
  it("picks the earliest planned session on or after today", () => {
    const list = [p("a", "2026-10-01"), p("c", "2026-10-20"), p("d", "2026-10-05")];
    expect(pickNextSession(null, list, "2026-10-05")?.key).toBe("d");
    expect(pickNextSession(null, list, "2026-10-06")?.key).toBe("c");
  });
  it("returns null when nothing is upcoming", () => {
    expect(pickNextSession(null, [p("a", "2026-01-01")], "2026-10-05")).toBeNull();
  });
  // Bug: a session that was already played still counted as "next" once its date came round.
  it("ignores a session that was played or started, whatever its plan says", () => {
    const played = { ...p("a", "2026-10-06"), played_on: "2026-10-06" };
    const started = { ...p("b", "2026-10-07"), started_at: "2026-10-07T19:00:00Z" };
    expect(pickNextSession(null, [played, started], "2026-10-05")).toBeNull();
  });
  it("is the next regular evening when nothing deviates (#1213)", () => {
    expect(pickNextSession(thursdays, [], "2026-11-20")).toMatchObject({ date: "2026-11-26", status: "regular" });
  });
  it("shows the moved evening on its new date in place of the regular one", () => {
    const moved = p("m", "2026-11-21", "proposed", "2026-11-19");
    expect(pickNextSession(thursdays, [moved], "2026-11-16")).toMatchObject({ key: "m", date: "2026-11-21", status: "proposed" });
  });
  it("orders a one-off before a regular evening later the same week", () => {
    expect(pickNextSession(thursdays, [p("o", "2026-11-17")], "2026-11-16")?.key).toBe("o");
  });
});

describe("scheduledEvenings", () => {
  // Bug: a regular evening that was started from the cadence showed up again as an upcoming evening.
  it("does not list a regular evening a played session already stands in for", () => {
    const playedIt = { ...p("x", "2026-11-19", "regular", "2026-11-19"), started_at: "2026-11-19T19:30:00Z" };
    expect(scheduledEvenings(thursdays, [playedIt], "2026-11-16", "2026-11-26").map((e) => e.date)).toEqual(["2026-11-26"]);
  });
  it("still fills the limit when the first evenings were taken over", () => {
    const moved = [p("m1", "2026-11-20", "confirmed", "2026-11-19"), p("m2", "2026-11-27", "confirmed", "2026-11-26")];
    expect(scheduledEvenings(thursdays, moved, "2026-11-16", null, 3).map((e) => e.date)).toEqual(["2026-11-20", "2026-11-27", "2026-12-03"]);
  });

  describe("a cancelled regular evening (cadence.skipped_dates)", () => {
    const skipping = { ...thursdays, skipped_dates: ["2026-11-19", "2026-11-26"] } as SessionCadence;
    it("is left out, and does not starve the limit", () => {
      expect(scheduledEvenings(skipping, [], "2026-11-16", null, 2).map((e) => e.date)).toEqual(["2026-12-03", "2026-12-10"]);
      expect(pickNextSession(skipping, [], "2026-11-16")?.date).toBe("2026-12-03");
    });
    it("is listed, flagged, when asked for, so the timeline can offer Restore", () => {
      const all = scheduledEvenings(skipping, [], "2026-11-16", null, 3, true);
      expect(all.map((e) => [e.date, e.skipped])).toEqual([
        ["2026-11-19", true],
        ["2026-11-26", true],
        ["2026-12-03", false],
      ]);
    });
    it("is not today's settled evening", () => {
      expect(todaysScheduledSession(skipping, [], "2026-11-19")).toBeNull();
    });
  });
});

describe("planned and held", () => {
  const plan = p("a", "2026-12-01");
  it("a plan is planned until it starts or is marked played", () => {
    expect(isPlanned(plan)).toBe(true);
    expect(isPlanned({ ...plan, started_at: "2026-12-01T19:00:00Z" })).toBe(false);
    expect(isPlanned({ ...plan, played_on: "2026-12-01" })).toBe(false);
    const unplanned = { ...plan, schedule_status: null, scheduled_on: null };
    expect(isPlanned(unplanned)).toBe(false);
  });
  it("held means it happened: started or played_on, never a mere plan", () => {
    expect(isHeld(plan)).toBe(false);
    expect(isHeld({ ...plan, played_on: "2026-12-01" })).toBe(true);
    expect(isHeld({ ...plan, started_at: "2026-12-01T19:00:00Z" })).toBe(true);
  });
  it("a missed session is a plan whose day has gone by", () => {
    const rows = [p("old", "2026-11-20"), p("today", "2026-12-01"), { ...p("done", "2026-11-21"), played_on: "2026-11-21" }];
    expect(missedSessions(rows, "2026-12-01").map((r) => r.id)).toEqual(["old"]);
    expect(isMissed(plan, "2026-12-01")).toBe(false);
  });
});

describe("sessionTimeRange", () => {
  it("adds the duration", () => {
    expect(sessionTimeRange({ time: "19:30", durationMinutes: 210 })).toBe("19:30 to 23:00");
    // What the database actually returns for a `time` column.
    expect(sessionTimeRange({ time: "19:30:00", durationMinutes: 210 })).toBe("19:30 to 23:00");
    expect(sessionTimeRange({ time: "19:30:00", durationMinutes: 0 })).toBe("19:30");
  });
  it("shows only the start for a negative duration or a time that is not a clock", () => {
    expect(sessionTimeRange({ time: "19:30", durationMinutes: -30 })).toBe("19:30");
    expect(sessionTimeRange({ time: "late", durationMinutes: 30 })).toBeNull();
  });
  it("wraps past midnight", () => {
    expect(sessionTimeRange({ time: "22:00", durationMinutes: 180 })).toBe("22:00 to 01:00");
  });
  it("is null without a time", () => {
    expect(sessionTimeRange({ time: null, durationMinutes: 180 })).toBeNull();
  });
});

describe("absenceTally", () => {
  it("counts everyone as coming except those out that evening", () => {
    const rows = [{ absent_on: "2026-11-19" }, { absent_on: "2026-11-26" }];
    expect(absenceTally(rows, "2026-11-19", 4)).toEqual({ yes: 3, answered: 1, total: 4 });
  });
});

describe("daysUntil / countdownLabel", () => {
  it("counts calendar days across month and DST boundaries", () => {
    expect(daysUntil("2026-11-01", "2026-10-25")).toBe(7);
    expect(daysUntil("2026-10-05", "2026-10-05")).toBe(0);
    expect(daysUntil("2026-10-04", "2026-10-05")).toBe(-1);
  });
  it("words the countdown", () => {
    expect(countdownLabel(0)).toBe("today");
    expect(countdownLabel(1)).toBe("tomorrow");
    expect(countdownLabel(6)).toBe("in 6 days");
  });
});

describe("rsvp", () => {
  const rows = [
    { session_id: "a", user_id: "u1", available: true },
    { session_id: "a", user_id: "u2", available: false },
    { session_id: "b", user_id: "u1", available: true },
    { session_id: "b", user_id: "u2", available: true },
  ];
  it("tallies", () => {
    expect(rsvpTally(rows, "a", 4)).toEqual({ yes: 1, answered: 2, total: 4 });
    expect(rsvpTally(rows, "b", 4)).toEqual({ yes: 2, answered: 2, total: 4 });
    expect(rsvpTally(rows, "z", 4)).toEqual({ yes: 0, answered: 0, total: 4 });
  });
  it("reads my answer, null when unanswered", () => {
    expect(myRsvp(rows, "a", "u2")).toBe(false);
    expect(myRsvp(rows, "a", "u1")).toBe(true);
    // The same player answered the other session differently.
    expect(myRsvp(rows, "b", "u2")).toBe(true);
    expect(myRsvp(rows, "a", "u3")).toBeNull();
    expect(myRsvp(rows, "a", undefined)).toBeNull();
  });
});

describe("a renamed regular evening (status 'regular', 9 Dec 2026)", () => {
  const renamed = { ...p("r", "2026-11-26", "regular", "2026-11-26"), title: "The Heist" };

  it("stays a regular evening, answered by absences, under its own name", () => {
    const evenings = scheduledEvenings(thursdays, [renamed], "2026-11-16", null, 3);
    // Session stays null: the Hearth reads a null session as "absences, not RSVPs".
    expect(evenings[1]).toMatchObject({ date: "2026-11-26", status: "regular", title: "The Heist", session: renamed });
    // The rename touches its own evening only; the rest keep the rhythm's title.
    expect(evenings.map((e) => e.title)).toEqual(["Session", "The Heist", "Session"]);
  });

  it("shows nowhere once the rhythm has dropped its evening", () => {
    const orphan = { ...p("o", "2026-11-27", "regular", "2026-11-27"), title: "Lost" };
    expect(scheduledEvenings(thursdays, [orphan], "2026-11-16", "2026-11-30").map((e) => e.title)).toEqual(["Session", "Session"]);
  });

  const plain = scheduledEvenings(thursdays, [], "2026-11-26", "2026-11-26")[0];
  const named = scheduledEvenings(thursdays, [renamed], "2026-11-26", "2026-11-26")[0];

  it.each([
    ["a new name on a plain evening creates the row", plain, "  The Heist ", { kind: "create", title: "The Heist" }],
    ["an empty name on a plain evening writes nothing", plain, "  ", { kind: "none" }],
    ["the rhythm's own title on a plain evening writes nothing", plain, "Session", { kind: "none" }],
    ["a new name on a renamed evening updates its row", named, "The Getaway", { kind: "update", id: "r", title: "The Getaway" }],
    ["the same name again writes nothing", named, "The Heist", { kind: "none" }],
    ["clearing a renamed evening deletes its row", named, "", { kind: "delete", id: "r" }],
    // app convention: a stored copy of the rhythm's title would pin it against the next change of the rhythm.
    ["the rhythm's title on a renamed evening deletes its row", named, "Session", { kind: "delete", id: "r" }],
  ])("%s", (_name, evening, title, expected) => {
    expect(renameWrite(evening, title, thursdays)).toEqual(expected);
  });

  it("restoring a moved evening that kept the rhythm's title deletes the row", () => {
    expect(restoreUpdate({ ...p("m", "2026-11-28", "proposed", "2026-11-26"), title: "Session" }, thursdays)).toBeNull();
  });

  it("restoring a moved evening with a name of its own keeps it as that evening's rename", () => {
    const moved = { ...p("m", "2026-11-28", "proposed", "2026-11-26"), title: "The Heist" };
    expect(restoreUpdate(moved, thursdays)).toEqual({
      schedule_status: "regular",
      scheduled_on: "2026-11-26",
      scheduled_time: "19:30:00",
      duration_minutes: 240,
    });
  });

  it("restoring a moved evening that has no title of its own deletes the row", () => {
    expect(restoreUpdate({ ...p("m", "2026-11-28", "proposed", "2026-11-26"), title: null }, thursdays)).toBeNull();
  });

  it("a created rename is the regular evening itself, on its own date", () => {
    expect(renamedEveningInsert(plain, "The Heist")).toEqual({
      title: "The Heist",
      scheduled_on: "2026-11-26",
      scheduled_time: "19:30:00",
      duration_minutes: 240,
      schedule_status: "regular",
      replaces_date: "2026-11-26",
    });
  });
});
