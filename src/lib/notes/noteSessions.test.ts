import { describe, expect, it } from "vitest";
import { chronicleNotes, listedNotes, noteHomeRoute, sessionOf, pickerName, previousSessionNote, sessionPickerOptions } from "./noteSessions";
import type { Note } from "@/types/notes.types";
import type { CampaignSession } from "@/types/session.types";
import { NO_PLAN } from "@/test/sessionPlan";

describe("sessionOf", () => {
  const log = [{ id: "a" }, { id: "b" }];
  it("finds the linked session", () => expect(sessionOf(log, "b")).toEqual({ id: "b" }));
  it("is null when unlinked, unknown or still loading", () => {
    expect(sessionOf(log, null)).toBeNull();
    expect(sessionOf(log, "z")).toBeNull();
    expect(sessionOf(undefined, "a")).toBeNull();
  });
});

function row(id: string, playedOn: string, over: Partial<CampaignSession> = {}): CampaignSession {
  return {
    id, campaign_id: "c", user_id: "u", number: null, title: null, played_on: playedOn,
    started_at: null, ended_at: null, created_at: `${playedOn}T00:00:00Z`, updated_at: "", ...NO_PLAN, ...over,
  };
}

describe("pickerName", () => {
  it("joins number and title", () => expect(pickerName({ number: 13, title: "Bells" })).toBe("Session 13 · Bells"));
  it("copes with either missing", () => {
    expect(pickerName({ number: 13, title: null })).toBe("Session 13");
    expect(pickerName({ number: null, title: " Bells " })).toBe("Bells");
    expect(pickerName({ number: null, title: null })).toBe("Unnumbered session");
    // Session zero is a real session, not a missing number.
    expect(pickerName({ number: 0, title: null })).toBe("Session 0");
  });
});

describe("sessionPickerOptions", () => {
  const log = [
    row("old", "2026-01-01", { number: 1 }),
    row("new", "2026-03-01", { number: 3, recap_note_id: "n1" }),
    row("live", "2026-04-01", { number: 4, started_at: "2026-04-01T18:00:00Z" }),
  ];

  // Bug caught: a session that already has a recap pushed below the others, or left out.
  it("offers every session, newest first, and says which is running", () => {
    expect(sessionPickerOptions(log).map((o) => [o.id, o.running])).toEqual([["live", true], ["new", false], ["old", false]]);
  });

  it("calls a session that has started and ended finished, not running", () => {
    const finished = row("f", "2026-03-01", { started_at: "2026-03-01T18:00:00Z", ended_at: "2026-03-01T22:00:00Z" });
    expect(sessionPickerOptions([finished])[0]?.running).toBe(false);
  });

  it("shows no day for an unreadable date", () => {
    expect(sessionPickerOptions([row("bad", "not-a-date")])[0]?.day).toBe("");
  });

  it("shows no day for a session with neither a start nor a played date", () => {
    const undated = row("u", "2026-03-01", { played_on: null, created_at: "2026-05-05T10:00:00Z" });
    expect(sessionPickerOptions([undated])[0]?.day).toBe("");
  });

  it("formats the day as a short weekday", () => {
    expect(sessionPickerOptions(log).find((o) => o.id === "new")?.day).toBe("Sun 1 Mar");
  });
});

describe("previousSessionNote", () => {
  const dated = (id: string, sessionId: string): Note =>
    ({ id, session_id: sessionId, session_start_year: 1490, session_end_year: null } as Note);

  it("orders by the log, not by number", () => {
    const log = [row("a", "2026-01-01", { number: 9, recap_note_id: "na" }), row("b", "2026-02-01", { number: 2, recap_note_id: "nb" })];
    expect(previousSessionNote([dated("na", "a"), dated("nb", "b")], log)?.id).toBe("nb");
  });
  it("skips a session that is still running and offers the one before it", () => {
    const log = [
      row("done", "2026-01-01", { number: 1, started_at: "2026-01-01T18:00:00Z", ended_at: "2026-01-01T22:00:00Z", recap_note_id: "nd" }),
      row("live", "2026-02-01", { number: 2, started_at: "2026-02-01T18:00:00Z", recap_note_id: "nl" }),
    ];
    expect(previousSessionNote([dated("nd", "done"), dated("nl", "live")], log)?.id).toBe("nd");
  });
  it("ignores a note that is not its session's recap even when it carries dates", () => {
    // Fails if another note of the evening is offered as "last time".
    expect(previousSessionNote([dated("x", "a")], [row("a", "2026-01-01")])).toBeNull();
  });
});

describe("noteHomeRoute", () => {
  const log = [row("s1", "2026-01-01", { recap_note_id: "recap" })];
  // Bug caught: saving any note written during a session left the Notes list, or a recap moved off its session
  // still landed on that session.
  it.each([
    ["recap", "s1", "/sessions/s1"],
    ["other", "s1", "/notes"],
    ["recap", "s2", "/notes"],
    ["recap", null, "/notes"],
  ])("lands note %s of session %s on %s", (noteId, sessionId, path) => {
    expect(noteHomeRoute(noteId, sessionId, log)).toBe(path);
  });
});

describe("chronicleNotes", () => {
  const sessions = [
    { id: "s1", started_at: null, played_on: "2026-10-01", schedule_status: null },
    { id: "s2", started_at: "2026-10-15T18:00:00Z", played_on: null, schedule_status: null },
  ];
  const n = (id: string, session_id: string | null) => ({ id, session_id, created_at: "2026-11-01T00:00:00Z" });

  const recaps = new Set(["a", "c", "p"]);

  it("keeps only recaps, newest session first, whatever order the notes arrive in", () => {
    expect(chronicleNotes([n("a", "s1"), n("b", null), n("h", "s2"), n("c", "s2")], recaps, sessions).map((x) => x.id)).toEqual(["c", "a"]);
  });

  // Fails if a planned session (status set, not started, not played) is chronicled like a held one.
  it("leaves out a note on a session that is only planned", () => {
    const withPlan = [...sessions, { id: "s3", started_at: null, played_on: null, schedule_status: "confirmed" as const }];
    expect(chronicleNotes([n("a", "s1"), n("p", "s3")], recaps, withPlan).map((x) => x.id)).toEqual(["a"]);
  });

  it("orders by the session's day, not by when the note was written", () => {
    const late = { ...n("a", "s1"), created_at: "2026-12-01T00:00:00Z" };
    expect(chronicleNotes([late, n("c", "s2")], recaps, sessions).map((x) => x.id)).toEqual(["c", "a"]);
  });
});

describe("listedNotes", () => {
  // Fails if a note written during a session is hidden from DM Notes without being anyone's recap: seen nowhere.
  it("leaves out the recaps only", () => {
    expect(listedNotes([{ id: "recap" }, { id: "during" }], new Set(["recap"])).map((x) => x.id)).toEqual(["during"]);
  });
});
