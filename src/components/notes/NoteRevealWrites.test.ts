// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { Note } from "@/types/notes.types";

const mocks = vi.hoisted(() => ({ mutate: vi.fn() }));

vi.mock("vue-router", async () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({ push: vi.fn() }), RouterLink: (await import("@/test/routerLinkStub")).RouterLinkStub }));
vi.mock("@/composables/notes/useNotes", () => ({
  useUpdateNote: () => ({ mutate: mocks.mutate }),
  useDeleteNote: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/notes/useNoteSession", () => ({ useNoteSession: () => ({ value: null }) }));
vi.mock("@/composables/sessions/useCampaignSessions", () => ({ useAllCampaignSessions: () => ({ data: { value: [] } }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock("@/composables/campaign/useTableAccess", () => ({ useTableAccess: () => ({ open: { value: false } }) }));

const NoteRow = (await import("./NoteRow.vue")).default;
const NoteCard = (await import("./NoteCard.vue")).default;
const NoteSheet = (await import("./NoteSheet.vue")).default;

const note = { id: "n1", title: "The Heist", content: null, tags: [], session_id: null, is_pinned: false, audience: "members", audience_members: ["pc-1"], updated_at: "2026-11-01T00:00:00Z" } as unknown as Note;
const stubs = { AudienceValueRevealControl: true, EntityListRow: { template: "<div><slot name='actions' /></div>" }, NoteReading: true, NoteTellSitting: true, RichTextViewer: true, TagChips: true };

describe("a note's reveal control writes the audience pair (#1292 PR 6c)", () => {
  beforeEach(() => mocks.mutate.mockReset());

  // Bug caught: the control's value written to the dropped player_visible_to list, or only half the pair, so a reveal
  // from the list row, the card or the sheet never reached the database.
  it.each([
    ["NoteRow", NoteRow],
    ["NoteCard", NoteCard],
    ["NoteSheet", NoteSheet],
  ])("%s sends the whole pair and the control reads it back", async (_name, component) => {
    const w = mount(component, { props: { note }, global: { stubs } });
    const control = w.getComponent({ name: "AudienceValueRevealControl" });
    expect(control.props()).toMatchObject({ audience: "members", audienceMembers: ["pc-1"] });
    await control.vm.$emit("change", { audience: "party", audience_members: [] });
    expect(mocks.mutate).toHaveBeenCalledWith({ id: "n1", update: { audience: "party", audience_members: [] } });
  });
});
