import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";

vi.mock("@/composables/sessions/usePlayerSessions", () => ({
  usePlayerSessions: () => ({ data: ref([{ id: "s1", number: 7, title: "The Guild" }]) }),
}));

import PlayerJournalDmNotesTab from "./PlayerJournalDmNotesTab.vue";
import type { Note } from "@/types/notes.types";

const note = (id: string, session_id: string | null): Note => ({ id, title: `Title ${id}`, session_id, content: "", tags: [], is_pinned: false, created_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-01T10:00:00Z" }) as unknown as Note;

const mountTab = (dmNotes: Note[]) =>
  mount(PlayerJournalDmNotesTab, {
    props: { isLoading: false, dmNotes, selectedNote: null, isNoteNew: () => false, formatDate: () => "1 Nov" },
    global: {
      stubs: {
        VirtualGrid: { props: ["items"], template: "<div><slot v-for='item in items' :item='item' /></div>" },
        JournalCard: { props: ["title", "categoryLabel"], template: "<article data-testid='card'>{{ categoryLabel }}: {{ title }}</article>" },
      },
    },
  });

describe("PlayerJournalDmNotesTab", () => {
  // Bug caught: a handout shared during a session losing which evening it came from, now that it is listed here.
  it("tags a note written during a session with that session, and a plain one as a note", () => {
    const w = mountTab([note("plain", null), note("sess", "s1")]);
    expect(w.findAll("[data-testid=card]").map((c) => c.text())).toEqual(["Note: Title plain", "Session 7: Title sess"]);
  });

  it("shows the empty words when there is nothing to list", () => {
    expect(mountTab([]).text()).toContain("No notes shared by your DM yet.");
  });
});
