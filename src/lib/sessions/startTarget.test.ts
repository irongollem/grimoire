import { describe, expect, it } from "vitest";
import type { SessionCadence } from "@/types/scheduling.types";
import type { SessionPlanRow } from "@/types/session.types";
import { pickStartTarget, startOptionsOf } from "./startTarget";

const row = (id: string, patch: Partial<SessionPlanRow> = {}): SessionPlanRow => ({
  id,
  number: null,
  title: null,
  played_on: null,
  started_at: null,
  ended_at: null,
  scheduled_on: null,
  scheduled_time: null,
  duration_minutes: null,
  schedule_status: null,
  replaces_date: null,
  min_attendance: null,
  schedule_note: null,
  ...patch,
});
const plan = (id: string, scheduled_on: string, schedule_status: SessionPlanRow["schedule_status"], patch: Partial<SessionPlanRow> = {}) =>
  row(id, { scheduled_on, schedule_status, ...patch });
const played = (id: string, number: number) => row(id, { number, played_on: "2026-01-01" });

// Thursdays: 3, 10, 17 December 2026.
const thursdays = {
  repeat: "weekly", every_weeks: 1, weekday: 4, week_of_month: null, starts_on: "2026-11-16", ends_on: null,
  start_time: "19:30:00", duration_minutes: 240, title: "Session", skipped_dates: [] as string[],
} as SessionCadence;

const TODAY = "2026-12-10"; // a Thursday

const pick = (rows: SessionPlanRow[], cadence: SessionCadence | null = null, today = TODAY) => pickStartTarget({ rows, cadence, today });

describe("pickStartTarget", () => {
  it("defaults to a confirmed session within the window, with its own title and number", () => {
    const t = pick([plan("a", "2026-12-12", "confirmed", { title: "The Heist", number: 14 }), played("p", 13)]);
    expect(t.default).toMatchObject({ kind: "session", sessionId: "a", title: "The Heist", number: 14, caption: "Scheduled for Saturday 12 December" });
  });

  it("takes the next free number when the planned row has none", () => {
    expect(pick([plan("a", "2026-12-12", "confirmed"), played("p", 13)]).default).toMatchObject({ number: 14 });
  });

  // Bug: a planned row carrying number 20 must count towards "highest + 1" for a new session.
  it("numbers a new session from the highest number over every row, planned ones included", () => {
    const t = pick([played("p", 13), plan("far", "2027-03-01", "confirmed", { number: 20 })]);
    expect(t.default).toMatchObject({ kind: "new", number: 21, title: null });
  });

  it("offers the earliest by date as default and the rest as selectable", () => {
    const t = pick([plan("late", "2026-12-14", "confirmed"), plan("soon", "2026-12-11", "confirmed")]);
    expect(t.candidates.map((c) => c.key)).toEqual(["soon", "late", "new"]);
    expect(t.default.key).toBe("soon");
  });

  it("counts yesterday and today + 7 in, today + 8 out", () => {
    expect(pick([plan("y", "2026-12-09", "confirmed")]).default.key).toBe("y");
    expect(pick([plan("w", "2026-12-17", "confirmed")]).default.key).toBe("w");
    expect(pick([plan("x", "2026-12-18", "confirmed")]).default.kind).toBe("new");
  });

  // Bug (#1437 review): a plan further than a week ahead had no Start at all, so a table meeting early made a
  // second record. It is offered, never the default.
  it("offers a plan more than a week ahead, after the rest, never as default", () => {
    const t = pick([plan("far", "2026-12-23", "proposed"), plan("w", "2026-12-12", "confirmed")]);
    expect(t.default.key).toBe("w");
    expect(t.candidates.map((c) => c.key)).toEqual(["w", "far", "new"]);
  });

  it("a regular-status row (a renamed evening) is a default too", () => {
    expect(pick([plan("r", "2026-12-10", "regular", { replaces_date: "2026-12-10", title: "The Heist" })], thursdays).default).toMatchObject({
      kind: "session", sessionId: "r", title: "The Heist",
    });
  });

  // Bug (#1437 review): a plan scheduled with the default Propose was never Start's default, so starting the
  // evening made a second, blank record beside it: t8's double record.
  it("only a proposed row in the window: it is the default, so starting it confirms that plan", () => {
    const t = pick([plan("p", "2026-12-12", "proposed")]);
    expect(t.default).toMatchObject({ kind: "session", sessionId: "p" });
    expect(t.candidates.map((c) => c.key)).toEqual(["p", "new"]);
  });

  it("a confirmed row beats a proposed one in the same window", () => {
    const t = pick([plan("p", "2026-12-11", "proposed"), plan("c", "2026-12-13", "confirmed")]);
    expect(t.default.key).toBe("c");
    expect(t.candidates.map((c) => c.key)).toEqual(["c", "p", "new"]);
  });

  // Bug: last week's unplayed plan became the default and Start re-opened a dead evening.
  it("a planned row before yesterday is offered, never the default", () => {
    const t = pick([plan("old", "2026-12-03", "confirmed")]);
    expect(t.default.kind).toBe("new");
    expect(t.candidates.map((c) => c.key)).toEqual(["old", "new"]);
  });

  it("a computed regular evening today is the default and starts with its date", () => {
    expect(pick([], thursdays).default).toMatchObject({ kind: "cadence", cadenceDate: "2026-12-10", title: null, number: null });
  });

  it("yesterday's regular evening, unplayed, still counts", () => {
    expect(pick([], thursdays, "2026-12-11").default).toMatchObject({ kind: "cadence", cadenceDate: "2026-12-10" });
    expect(pick([], thursdays, "2026-12-12").default.kind).toBe("new");
  });

  // Bug: Start offered a regular evening the DM had cancelled.
  it("a skipped regular evening is not offered", () => {
    expect(pick([], { ...thursdays, skipped_dates: ["2026-12-10"] }).default.kind).toBe("new");
  });

  // Bug: an evening already played from the cadence was offered a second time.
  it("a regular evening a session row already stands in for is not offered again", () => {
    const done = row("d", { replaces_date: "2026-12-10", schedule_status: "regular", scheduled_on: "2026-12-10", started_at: "2026-12-10T19:30:00Z" });
    expect(pick([done], thursdays).default.kind).toBe("new");
    const moved = plan("m", "2026-12-20", "confirmed", { replaces_date: "2026-12-10" });
    expect(pick([moved], thursdays).default.kind).toBe("new");
  });

  it("a started or played session is never a candidate", () => {
    const t = pick([plan("s", "2026-12-10", "confirmed", { started_at: "2026-12-10T19:00:00Z" })]);
    expect(t.candidates.map((c) => c.key)).toEqual(["new"]);
  });

  it("with nothing at all, a new session with a blank title and no number", () => {
    expect(pick([]).default).toEqual({ kind: "new", key: "new", number: null, title: null, caption: "A new session" });
  });
});

describe("startOptionsOf", () => {
  // Each kind must name what it is, or the start makes a second row beside the scheduled one.
  it("sends the planned row, the regular evening, or neither for a new session", () => {
    const planned = pick([plan("a", "2026-12-12", "confirmed", { title: "The Heist", number: 14 })]).default;
    expect(startOptionsOf(planned)).toEqual({ number: 14, title: "The Heist", sessionId: "a" });
    expect(startOptionsOf(pick([played("p", 13)], thursdays).default)).toEqual({ number: 14, title: null, cadenceDate: TODAY });
    expect(startOptionsOf(pick([played("p", 13)]).default)).toEqual({ number: 14, title: null });
  });
});
