import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const enabledSeen = vi.hoisted(() => ({ notes: [] as boolean[] }));
vi.mock("@/composables/notes/useNotes", () => ({
  useNotes: (enabled: () => boolean) => {
    enabledSeen.notes.push(enabled());
    return { data: ref([
      { id: "n1", title: "The ferry", session_id: "s4" },
      { id: "n2", title: "Loose note", session_id: null },
      { id: "n3", title: "Shop list", session_id: "s4" },
    ]) };
  },
}));
vi.mock("@/composables/sessions/useCampaignSessions", () => ({
  useCampaignSessions: () => ({ data: ref([{ id: "s4", number: 4, title: "Into the Mere", recap_note_id: "n1" }]) }),
}));

const { useChronicleSessionOptions } = await import("./askSessionNotes");

describe("useChronicleSessionOptions", () => {
  // Bug caught: a recap drafted from any note of the evening (#1437), where only the session's recap is its Chronicle entry.
  it("lists only each session's recap, labelled by its session", () => {
    const { options } = useChronicleSessionOptions(() => true);
    expect(options.value).toEqual([{ id: "n1", name: "Session 4: Into the Mere: The ferry" }]);
  });

  // Bug caught: the always-mounted panel read every note of the campaign before any recap was asked for.
  it("reads nothing until enabled", () => {
    enabledSeen.notes = [];
    useChronicleSessionOptions(() => false);
    expect(enabledSeen.notes).toEqual([false]);
  });
});
