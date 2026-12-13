import { describe, expect, it } from "vitest";
import { restoreSessions } from "./backupSessions";

const TODAY = "2026-12-12";

describe("restoreSessions", () => {
  const idMap = new Map([["s-old", "s-new"]]);

  it("remaps the log and points notes at the restored sessions", () => {
    const { sessions, notes } = restoreSessions(
      {
        campaign_sessions: [{ id: "s-old", campaign_id: "x", user_id: "y", number: 3, started_at: null, ended_at: null }],
        notes: [{ id: "n", category: "session", session_id: "s-old" }, { id: "g", category: "general" }],
      },
      idMap, "camp", "me", TODAY,
    );
    expect(sessions).toEqual([expect.objectContaining({ id: "s-new", campaign_id: "camp", user_id: "me", number: 3 })]);
    expect(notes.map((n) => n.session_id)).toEqual(["s-new", null]);
  });

  // Bug caught: the session inserted still pointing at a note that does not exist yet, or at the old campaign's note.
  it("takes the recap off the session row and hands it back to be set, keeping the one the file names", () => {
    const { sessions, recaps } = restoreSessions(
      {
        campaign_sessions: [{ id: "s-old", recap_note_id: "late" }],
        notes: [
          { id: "early", session_id: "s-old", created_at: "2026-10-01T00:00:00Z" },
          { id: "late", session_id: "s-old", created_at: "2026-10-09T00:00:00Z" },
        ],
      },
      idMap, "camp", "me", TODAY,
    );
    expect(sessions[0]).not.toHaveProperty("recap_note_id");
    expect(recaps).toEqual([{ sessionId: "s-new", noteId: "late" }]);
  });

  // Bug caught: a file from before the pointer restored with every chronicle entry gone.
  it("names the earliest note of each session when the file predates the pointer", () => {
    const { recaps } = restoreSessions(
      {
        campaign_sessions: [{ id: "s-old" }],
        notes: [
          { id: "late", session_id: "s-old", created_at: "2026-10-09T00:00:00Z" },
          { id: "early", session_id: "s-old", created_at: "2026-10-01T00:00:00Z" },
        ],
      },
      idMap, "camp", "me", TODAY,
    );
    expect(recaps).toEqual([{ sessionId: "s-new", noteId: "early" }]);
  });

  it("drops the category an older backup carries, since a note has no such column now", () => {
    // Fails if the restore inserts `category`, which the database rejects once the column is gone.
    const { notes } = restoreSessions({ notes: [{ id: "n", category: "lore", title: "x" }] }, new Map(), "camp", "me", TODAY);
    expect(notes[0]).not.toHaveProperty("category");
  });

  it("closes a session that was running when the backup was taken", () => {
    const { sessions } = restoreSessions(
      { campaign_sessions: [{ id: "s-old", started_at: "2026-10-01T18:00:00Z", ended_at: null }], notes: [] },
      idMap, "camp", "me", TODAY,
    );
    expect(sessions[0].ended_at).toBe("2026-10-01T18:00:00Z");
  });

  it("keeps the end of a session that had already finished", () => {
    const { sessions } = restoreSessions(
      { campaign_sessions: [{ id: "s-old", started_at: "2026-10-01T18:00:00Z", ended_at: "2026-10-01T22:00:00Z" }], notes: [] },
      idMap, "camp", "me", TODAY,
    );
    expect(sessions[0].ended_at).toBe("2026-10-01T22:00:00Z");
  });

  it("does not make a session of a numbered note that is not a session note", () => {
    const { sessions, notes } = restoreSessions({ notes: [{ id: "n", category: "general", session_num: 4 }] }, new Map(), "camp", "me", TODAY);
    expect(sessions).toEqual([]);
    expect(notes[0].session_id).toBeNull();
  });

  it("turns a legacy numbered session note into a session", () => {
    const { sessions, notes } = restoreSessions(
      {
        notes: [{
          id: "n", category: "session", session_num: 7, title: " Ashes ",
          session_real_date: "2026-05-02", created_at: "2026-06-01T10:00:00Z",
        }],
      },
      new Map(), "camp", "me", TODAY,
    );
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ campaign_id: "camp", number: 7, title: "Ashes", played_on: "2026-05-02" });
    expect(notes[0].session_id).toBe(sessions[0].id);
    expect(notes[0]).not.toHaveProperty("session_num");
  });

  it.each([[undefined], ["the second of May"]])("dates a legacy note by the day it was written when its real date is %s", (real) => {
    const { sessions } = restoreSessions(
      { notes: [{ id: "n", category: "session", session_num: 1, title: "", session_real_date: real, created_at: "2026-06-01T10:00:00Z" }] },
      new Map(), "camp", "me", TODAY,
    );
    expect(sessions[0]).toMatchObject({ title: null, played_on: "2026-06-01" });
  });
});

describe("restoreSessions: a file from before one session record (#1437 t8)", () => {
  const fold = (backup: Parameters<typeof restoreSessions>[0], map = new Map<string, string>()) =>
    restoreSessions(backup, map, "camp", "me", TODAY);
  const proposal = (over: Record<string, unknown>) => ({
    id: "sp", status: "confirmed", title: "Session", proposed_date: "2026-12-20", proposed_time: "19:00:00",
    duration_minutes: 180, replaces_date: null, min_attendance: 3, notes: "Bring snacks", session_id: null,
    updated_at: "2026-12-01T00:00:00Z", ...over,
  });
  const played = { id: "s1", title: "", started_at: "2026-12-05T18:00:00Z", ended_at: "2026-12-05T22:00:00Z" };

  it("lays a linked plan onto its session and confirms a proposed one", () => {
    // Fails if the plan is dropped (the session loses its time and note) or "proposed" stays on a session that was started.
    const { sessions } = fold({ campaign_sessions: [played], notes: [], session_proposals: [proposal({ id: "sp", session_id: "s1", status: "proposed", title: "The Heist" })] });
    expect(sessions[0]).toMatchObject({
      scheduled_on: "2026-12-20", scheduled_time: "19:00:00", duration_minutes: 180, min_attendance: 3,
      schedule_note: "Bring snacks", schedule_status: "confirmed", title: "The Heist",
    });
  });

  it("keeps the session's own title over the plan's", () => {
    // Fails if the plan's title overwrites what the DM named the session.
    const { sessions } = fold({ campaign_sessions: [{ ...played, title: " Ashes " }], notes: [], session_proposals: [proposal({ session_id: "s1", title: "The Heist" })] });
    expect(sessions[0].title).toBe("Ashes");
  });

  it("does not take the rhythm's own title (or 'Session') for a name", () => {
    // Fails if every regular evening is titled after the rhythm.
    const { sessions } = fold({
      campaign_sessions: [played], notes: [], session_cadences: [{ id: "c", title: "Thursday game" }],
      session_proposals: [proposal({ session_id: "s1", title: "Thursday game" })],
    });
    expect(sessions[0].title).toBeNull();
  });

  it("lets the newest of two proposals on one session win", () => {
    // Fails if the older plan of a merged session is the one that is kept.
    const { sessions } = fold({
      campaign_sessions: [played], notes: [],
      session_proposals: [
        proposal({ id: "old", session_id: "s1", notes: "old", updated_at: "2026-11-01T00:00:00Z" }),
        proposal({ id: "new", session_id: "s1", notes: "new", updated_at: "2026-12-01T00:00:00Z" }),
      ],
    });
    expect(sessions[0].schedule_note).toBe("new");
  });

  it("makes an unlinked plan still ahead a planned session keeping the proposal's id, with a null generic title", () => {
    // Fails if the plan is lost, gets a fresh id (its answers lose their target) or keeps the title 'Session'.
    const { sessions } = fold({ notes: [], session_proposals: [proposal({ id: "sp-ahead", status: "proposed", replaces_date: "2026-12-20" })] }, new Map([["sp-ahead", "sp-new"]]));
    expect(sessions).toEqual([expect.objectContaining({
      id: "sp-new", campaign_id: "camp", user_id: "me", title: null, scheduled_on: "2026-12-20",
      schedule_status: "proposed", replaces_date: "2026-12-20",
    })]);
  });

  it("does not carry an unlinked plan from the past", () => {
    // Fails if past plans come back as sessions the DM must now clear ("Did these happen?").
    expect(fold({ notes: [], session_proposals: [proposal({ proposed_date: "2026-12-11" })] }).sessions).toEqual([]);
  });

  it("carries a plan dated today", () => {
    // Fails if the cut-off is '>' instead of '>=': tonight's game would vanish.
    expect(fold({ notes: [], session_proposals: [proposal({ proposed_date: TODAY })] }).sessions).toHaveLength(1);
  });

  it("does not carry a cancelled plan, linked or not, as a session", () => {
    // Fails if a cancelled plan lays itself on its session or becomes one.
    const { sessions } = fold({
      campaign_sessions: [played], notes: [],
      session_proposals: [proposal({ id: "a", session_id: "s1", status: "cancelled" }), proposal({ id: "b", status: "cancelled" })],
    });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).not.toHaveProperty("scheduled_on");
  });

  it("skips a cancelled regular evening still ahead on the rhythm, keeping the ones it had", () => {
    // Fails if the cancellation is lost (the evening reappears), a past one is added, or the rhythm's own skips are overwritten.
    const { cadences } = fold({
      notes: [], session_cadences: [{ id: "c", skipped_dates: ["2026-12-27"] }],
      session_proposals: [
        proposal({ id: "a", status: "cancelled", replaces_date: "2026-12-24" }),
        proposal({ id: "b", status: "cancelled", replaces_date: "2026-12-10" }),
        proposal({ id: "c2", status: "cancelled", replaces_date: null }),
      ],
    });
    expect(cadences[0].skipped_dates).toEqual(["2026-12-24", "2026-12-27"]);
  });

  it("points an answer at the session its plan became, and drops the ones whose plan did not come over", () => {
    // Fails if answers stay keyed by the proposal (the column is gone) or an orphan is inserted (FK failure).
    const { availability } = fold(
      {
        campaign_sessions: [played], notes: [],
        session_proposals: [proposal({ id: "linked", session_id: "s1" }), proposal({ id: "ahead" }), proposal({ id: "past", proposed_date: "2026-01-01" })],
        session_availability: [
          { id: "a1", session_proposal_id: "linked", available: true, updated_at: "2026-12-02T00:00:00Z" },
          { id: "a2", session_proposal_id: "ahead", available: false, updated_at: "2026-12-02T00:00:00Z" },
          { id: "a3", session_proposal_id: "past", available: true, updated_at: "2026-12-02T00:00:00Z" },
        ],
      },
      new Map([["s1", "s1-new"], ["ahead", "ahead-new"]]),
    );
    expect(availability.map((a) => a.session_id).sort()).toEqual(["ahead-new", "s1-new"]);
    expect(availability.every((a) => !("session_proposal_id" in a) && a.user_id === "me" && a.campaign_id === "camp")).toBe(true);
  });

  it("keeps one answer per session, the newest, since every row is the restorer's", () => {
    // Fails if two players' rows for one session reach the unique (session_id, user_id) index and abort the restore.
    const { availability } = fold({
      campaign_sessions: [played], notes: [], session_proposals: [proposal({ id: "p", session_id: "s1" })],
      session_availability: [
        { id: "a1", session_proposal_id: "p", available: true, updated_at: "2026-12-01T00:00:00Z" },
        { id: "a2", session_proposal_id: "p", available: false, updated_at: "2026-12-03T00:00:00Z" },
      ],
    });
    expect(availability).toEqual([expect.objectContaining({ id: "a2", available: false })]);
  });

  it("passes a current file's answers through, keyed by the remapped session", () => {
    // Fails if a file written since the fold loses its answers or keeps the old session id.
    const { availability } = fold(
      { campaign_sessions: [played], notes: [], session_availability: [{ id: "a", session_id: "s1", available: true }] },
      new Map([["s1", "s1-new"]]),
    );
    expect(availability[0].session_id).toBe("s1-new");
  });

  it("drops an answer whose session is not in the file", () => {
    // Fails if an orphan reaches the insert and breaks the foreign key mid-restore.
    const { availability } = fold({
      campaign_sessions: [played], notes: [],
      session_proposals: [proposal({ id: "p", session_id: "gone" })],
      session_availability: [{ id: "a1", session_proposal_id: "p", available: true }, { id: "a2", session_id: "gone", available: true }],
    });
    expect(availability).toEqual([]);
  });

  it("never takes the form's default 'Session' for a name, even when the rhythm has another title", () => {
    // Fails if only the rhythm's title is treated as generic.
    const { sessions } = fold({
      campaign_sessions: [played], notes: [], session_cadences: [{ id: "c", title: "Thursday game" }],
      session_proposals: [proposal({ session_id: "s1", title: "Session" })],
    });
    expect(sessions[0].title).toBeNull();
  });

  it("makes a duration that is not positive four hours and a quorum below one, one", () => {
    // Fails if a stored 0 or a null reaches the check constraints and aborts the restore.
    const { sessions } = fold({
      notes: [],
      session_proposals: [proposal({ id: "a", duration_minutes: 0, min_attendance: 0 }), proposal({ id: "b", duration_minutes: null, min_attendance: null })],
    });
    expect(sessions.map((x) => [x.duration_minutes, x.min_attendance])).toEqual([[240, 1], [240, 1]]);
  });

  it("skips the regular evening a past, unlinked plan was moved away from", () => {
    // Fails if the evening reappears as a computed one after its plan moved to a day that has since passed.
    const { cadences, sessions } = fold({
      notes: [], session_cadences: [{ id: "c" }],
      session_proposals: [
        proposal({ id: "a", status: "proposed", proposed_date: "2026-12-11", replaces_date: "2026-12-24" }),
        proposal({ id: "b", status: "proposed", proposed_date: "2026-12-11", replaces_date: "2026-12-01" }),
      ],
    });
    expect(cadences[0].skipped_dates).toEqual(["2026-12-24"]);
    expect(sessions).toEqual([]);
  });

  // Bug (#1437 review): a past plan that was never linked was dropped, though t8 had played it under a second row;
  // its RSVPs, quorum and note were lost. Where one session was held that day, the plan joins it.
  it("lays a past unlinked plan on the one session held that day, with its answers", () => {
    const { sessions, availability } = fold({
      campaign_sessions: [played], notes: [],
      session_proposals: [proposal({ id: "past", proposed_date: "2026-12-05", title: "The Heist", notes: "bring maps" })],
      session_availability: [{ id: "a1", session_proposal_id: "past", status: "yes", updated_at: "2026-12-01" }],
    });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ id: "s1", scheduled_on: "2026-12-05", schedule_note: "bring maps", title: "The Heist" });
    expect(availability.map((a) => a.session_id)).toEqual(["s1"]);
  });

  it("does not guess between two sessions held that day, nor take one a linked plan names", () => {
    const twice = fold({
      campaign_sessions: [played, { ...played, id: "s2" }], notes: [],
      session_proposals: [proposal({ id: "past", proposed_date: "2026-12-05" })],
    });
    expect(twice.sessions.every((x) => x.scheduled_on === undefined)).toBe(true);
    const claimed = fold({
      campaign_sessions: [played], notes: [],
      session_proposals: [
        proposal({ id: "past", proposed_date: "2026-12-05", notes: "unlinked", updated_at: "2026-12-09T00:00:00Z" }),
        proposal({ id: "linked", session_id: "s1", proposed_date: "2026-12-05", notes: "linked" }),
      ],
      session_availability: [
        { id: "a1", session_proposal_id: "past", status: "no", updated_at: "2026-12-09" },
        { id: "a2", session_proposal_id: "linked", status: "yes", updated_at: "2026-12-01" },
      ],
    });
    expect(claimed.sessions[0].schedule_note).toBe("linked");
    // The unlinked plan's answers are not the linked evening's: the session keeps its own plan's.
    expect(claimed.availability.map((a) => a.status)).toEqual(["yes"]);
  });

  // Bug (#1437 review): an evening started west of UTC has the next day's UTC date, so its plan matched nothing.
  it("finds the session of an evening started west of UTC", () => {
    const west = { id: "s9", title: "", started_at: "2026-12-05T02:00:00Z", ended_at: "2026-12-05T04:00:00Z" };
    const { sessions } = fold({ campaign_sessions: [west], notes: [], session_proposals: [proposal({ id: "w", proposed_date: "2026-12-04" })] });
    expect(sessions[0]).toMatchObject({ id: "s9", scheduled_on: "2026-12-04" });
  });

  // Bug (#1437 review): the losing one of two proposals on a merged session dropped its moved evening, which came back.
  it("skips the evening a losing proposal moved away", () => {
    const { cadences } = fold({
      campaign_sessions: [played], notes: [], session_cadences: [{ id: "c" }],
      session_proposals: [
        proposal({ id: "win", session_id: "s1", updated_at: "2026-12-09T00:00:00Z" }),
        proposal({ id: "lose", session_id: "s1", replaces_date: "2026-12-31" }),
      ],
    });
    expect(cadences[0].skipped_dates).toEqual(["2026-12-31"]);
  });
});

