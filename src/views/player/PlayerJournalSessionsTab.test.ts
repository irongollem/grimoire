import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { enableAutoUnmount, mount } from "@vue/test-utils";

const state = vi.hoisted(() => ({
  notes: [] as unknown[],
  sessions: [] as unknown[],
  unread: [] as { kind: string; entity_id: string }[],
  marked: [] as { entityType: string; entityId: string }[],
  noteReads: 0,
  recaps: [] as string[],
}));

vi.mock("@/composables/sessions/useRecapNote", () => ({
  usePlayerRecapNoteIds: () => ({ recapIds: ref(new Set(state.recaps)), isLoading: ref(false) }),
}));

vi.mock("@/composables/notes/useNotes", () => ({
  usePlayerVisibleNotes: () => {
    state.noteReads += 1;
    return { data: ref(state.notes), isLoading: ref(false) };
  },
}));
vi.mock("@/composables/sessions/usePlayerSessions", () => ({ usePlayerSessions: () => ({ data: ref(state.sessions) }) }));
vi.mock("@/composables/player/useMyUnread", () => ({
  useIsUnread: (kind: string) => (id: string) => state.unread.some((r) => r.kind === kind && r.entity_id === id),
}));
vi.mock("@/composables/player/useReadItems", () => ({
  useMarkRead: () => ({ mutate: (v: { entityType: string; entityId: string }) => state.marked.push(v) }),
}));
vi.mock("@/stores/calendar", () => ({
  useCalendarStore: () => ({ adapter: { formatDate: (y: number, m: number | null, d: number | null) => `${d}/${m}/${y} AR` } }),
}));
vi.mock("@/components/notes/NoteReading.vue", () => ({ default: { template: "<span />" } }));
vi.mock("@/components/common/richtext/RichTextViewer.vue", () => ({
  default: { props: ["content"], template: "<div class='rte'>{{ content }}</div>" },
}));

import PlayerJournalSessionsTab from "./PlayerJournalSessionsTab.vue";

enableAutoUnmount(afterEach);

const note = (id: string, over: Record<string, unknown>) => ({
  id, title: `Note ${id}`, content: `${id} body`, tags: [], ai_provenance: null, session_id: null, is_pinned: false,
  created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z",
  session_start_year: null, session_start_month: null, session_start_day: null, ...over,
});
const NO_PLAN = { scheduled_on: null, scheduled_time: null, duration_minutes: null, schedule_status: null, replaces_date: null, min_attendance: null, schedule_note: null };
const session = (id: string, number: number, title: string, played_on: string) => ({ id, number, title, played_on, started_at: null, ended_at: null, ...NO_PLAN });
const planned = (id: string, number: number, title: string) => ({ id, number, title, played_on: null, started_at: null, ended_at: null, ...NO_PLAN, schedule_status: "confirmed", scheduled_on: "2026-12-20" });

beforeEach(() => {
  state.notes = [];
  state.sessions = [];
  state.unread = [];
  state.marked = [];
  state.noteReads = 0;
  // "a" and "b" are recaps; "c" is a plain note.
  state.recaps = ["a", "b"];
});

describe("PlayerJournalSessionsTab", () => {
  it("lists shared recaps newest session first, and leaves every other note to DM Notes", () => {
    state.sessions = [session("s1", 1, "The Mere", "2026-10-01"), session("s2", 2, "The Guild", "2026-10-15")];
    state.notes = [
      note("a", { session_id: "s1", title: "Into the Mere" }),
      note("b", { session_id: "s2", title: "The Guild Falls" }),
      note("c", { title: "A plain note" }),
      note("d", { session_id: "s2", title: "A handout from that evening" }),
    ];
    const text = mount(PlayerJournalSessionsTab).get("[data-testid=journal-sessions]").text();
    expect(text.indexOf("The Guild Falls")).toBeLessThan(text.indexOf("Into the Mere"));
    expect(text).toContain("Session 2: The Guild");
    expect(text).not.toContain("A plain note");
    expect(text).not.toContain("A handout from that evening");
  });

  // Fails if a note on a still-planned session is chronicled: the evening has not happened.
  it("leaves out a note whose session is only planned", () => {
    state.sessions = [session("s1", 1, "The Mere", "2026-10-01"), planned("s2", 2, "The Guild")];
    state.notes = [note("a", { session_id: "s1", title: "Into the Mere" }), note("b", { session_id: "s2", title: "Not yet played" })];
    const text = mount(PlayerJournalSessionsTab).get("[data-testid=journal-sessions]").text();
    expect(text).toContain("Into the Mere");
    expect(text).not.toContain("Not yet played");
  });

  // Fails if a session note's dot is judged from updated_at against a marker: one edited after it was read would light.
  it("dots a session note only when it is in the unread set, however recently it was edited", () => {
    state.notes = [note("a", { session_id: "s1", updated_at: "2026-12-01T00:00:00Z" }), note("b", { session_id: "s2" })];
    state.unread = [{ kind: "note", entity_id: "b" }];
    const dots = mount(PlayerJournalSessionsTab).findAllComponents({ name: "EntityNewDot" }).map((d) => d.props("isNew"));
    expect(dots.filter(Boolean)).toHaveLength(1);
  });

  it("dates a session note in the world through the calendar, and opens it marking the note read", async () => {
    state.sessions = [session("s1", 1, "The Mere", "2026-10-01")];
    state.notes = [note("a", { session_id: "s1", session_start_year: 1492, session_start_month: 3, session_start_day: 9 })];
    const w = mount(PlayerJournalSessionsTab);
    expect(w.text()).toContain("9/3/1492 AR");
    expect(w.text()).not.toContain("a body");
    await w.find("button").trigger("click");
    expect(w.text()).toContain("a body");
    expect(state.marked).toEqual([{ entityType: "note", entityId: "a" }]);
  });

  it("reads notes through the preview-aware player read, never a table of its own", () => {
    mount(PlayerJournalSessionsTab);
    expect(state.noteReads).toBe(1);
  });

  it("says no write-up is shared yet when only plain notes are", () => {
    state.notes = [note("c", { title: "A plain note" })];
    const w = mount(PlayerJournalSessionsTab);
    expect(w.text()).toContain("has not shared a session write-up yet");
    expect(w.find("[data-testid=journal-sessions]").exists()).toBe(false);
  });
});
