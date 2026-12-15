import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h as render } from "vue";

const h = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    notes: ref<{ id: string; session_id: string; content: string }[]>([]),
    failed: ref(false),
    create: vi.fn(),
    update: vi.fn(),
    fetch: vi.fn(),
    claim: vi.fn(),
    remove: vi.fn(),
    rows: ref<{ id: string; recap_note_id: string | null }[]>([]),
    route: { name: "dashboard", params: {} as Record<string, string>, query: {} as Record<string, string> },
  };
});
vi.mock("vue-router", () => ({ useRoute: () => h.route }));
vi.mock("@/composables/notes/useNotes", () => ({
  useNotes: () => ({ data: h.notes, isError: h.failed }),
  useDeleteNote: () => ({ mutateAsync: h.remove }),
  useCreateNote: () => ({ mutateAsync: h.create }),
  useUpdateNote: () => ({ mutateAsync: h.update }),
}));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock("@/composables/sessions/useCampaignSessions", () => ({
  CAMPAIGN_SESSIONS_KEY: "campaign-sessions",
  useAllCampaignSessions: () => ({ data: h.rows }),
}));
vi.mock("@/lib/sessions/recapNote", () => ({ fetchRecapNote: h.fetch, claimRecapNote: h.claim }));
vi.mock("@/components/common/richtext/RichTextEditor.vue", () => ({
  default: defineComponent({
    props: ["modelValue"],
    emits: ["update:modelValue"],
    setup: (props, { emit }) => () =>
      render("textarea", {
        value: props.modelValue ?? "",
        onInput: (e: Event) => emit("update:modelValue", (e.target as HTMLTextAreaElement).value),
      }),
  }),
}));

import SessionSheetNote from "./SessionSheetNote.vue";

enableAutoUnmount(afterEach);

const doc = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const session = { id: "s1", number: 7, title: null, played_on: "2026-12-13", recap_note_id: null } as never;
const mountNote = () => mount(SessionSheetNote, { props: { session }, global: { stubs: { AppButton: true } } });

beforeEach(() => {
  h.notes.value = [{ id: "n1", session_id: "s1", content: doc("before") }];
  h.create.mockReset();
  h.update.mockReset();
  h.fetch.mockReset();
  h.fetch.mockResolvedValue(null);
  h.claim.mockReset();
  h.claim.mockImplementation(async (_session: string, note: string) => note);
  h.remove.mockReset();
  h.rows.value = [{ id: "s1", recap_note_id: "n1" }];
  h.route = { name: "dashboard", params: {}, query: {} };
});

describe("SessionSheetNote", () => {
  // Bug caught (#1437): the sheet opened the first note linked to the session instead of its recap.
  it("writes into the session's recap, not another note of that evening", async () => {
    h.notes.value = [{ id: "n0", session_id: "s1", content: doc("a shop list") }, ...h.notes.value];
    const wrapper = mountNote();
    await wrapper.get("textarea").setValue(doc("after"));
    await wrapper.vm.flush();
    expect(h.update).toHaveBeenCalledWith({ id: "n1", update: { content: doc("after") } });
    expect(h.create).not.toHaveBeenCalled();
  });

  it("offers no editor over a legacy HTML note", async () => {
    h.notes.value = [{ id: "n1", session_id: "s1", content: "<p>old</p>" }];
    const wrapper = mountNote();
    expect(wrapper.find("textarea").exists()).toBe(false);
    expect(await wrapper.vm.flush()).toEqual({ saved: true, noteId: "n1" });
    expect(h.update).not.toHaveBeenCalled();
  });

  it("keeps unsaved words when the note changes elsewhere", async () => {
    const wrapper = mountNote();
    await wrapper.get("textarea").setValue(doc("mine"));
    h.notes.value = [{ id: "n1", session_id: "s1", content: doc("theirs") }];
    await flushPromises();
    expect(wrapper.get("textarea").element.value).toBe(doc("mine"));
  });

  const written = () => h.update.mock.calls.at(-1)?.[0].update.content as string;

  it("creates the session's note on the first words", async () => {
    h.notes.value = [];
    h.rows.value = [{ id: "s1", recap_note_id: null }];
    h.create.mockResolvedValue({ id: "new" });
    const wrapper = mountNote();
    await wrapper.get("textarea").setValue(doc("first"));
    expect(await wrapper.vm.flush()).toEqual({ saved: true, noteId: "new" });
    expect(h.create).toHaveBeenCalledWith(expect.objectContaining({ session_id: "s1", content: doc("first") }));
    expect(h.claim).toHaveBeenCalledWith("s1", "new");
  });

  // Bug caught: the claim lost to a note named meanwhile, and the words stayed in a second note nobody reads.
  it("adds the words to the note named first when the claim loses", async () => {
    h.notes.value = [];
    h.rows.value = [{ id: "s1", recap_note_id: null }];
    h.create.mockResolvedValue({ id: "new" });
    h.claim.mockResolvedValue("n9");
    h.fetch.mockResolvedValueOnce(null).mockResolvedValue({ id: "n9", session_id: "s1", content: doc("theirs") });
    const wrapper = mountNote();
    await wrapper.get("textarea").setValue(doc("mine"));
    expect(await wrapper.vm.flush()).toEqual({ saved: true, noteId: "n9" });
    expect(h.update.mock.calls[0]?.[0].id).toBe("n9");
    expect(written()).toContain("theirs");
    expect(written()).toContain("mine");
    expect(h.remove).toHaveBeenCalledWith("new");
  });

  it("adds to a recap another device made, asked for before creating", async () => {
    h.notes.value = [];
    h.rows.value = [{ id: "s1", recap_note_id: null }];
    h.fetch.mockResolvedValue({ id: "n9", session_id: "s1", content: doc("theirs") });
    const wrapper = mountNote();
    await wrapper.get("textarea").setValue(doc("mine"));
    await wrapper.vm.flush();
    expect(h.fetch).toHaveBeenCalledWith("s1");
    expect(h.create).not.toHaveBeenCalled();
    expect(written()).toContain("theirs");
    expect(written()).toContain("mine");
  });

  it("never replaces a note that turns up under unsaved first words", async () => {
    h.notes.value = [];
    h.rows.value = [{ id: "s1", recap_note_id: null }];
    const wrapper = mountNote();
    await wrapper.get("textarea").setValue(doc("mine"));
    h.notes.value = [{ id: "n9", session_id: "s1", content: doc("theirs") }];
    h.rows.value = [{ id: "s1", recap_note_id: "n9" }];
    await flushPromises();
    await wrapper.vm.flush();
    expect(written()).toContain("theirs");
    expect(written()).toContain("mine");
  });

  it("creates once when the sheet is reopened while the first create is in flight", async () => {
    h.notes.value = [];
    h.rows.value = [{ id: "s1", recap_note_id: null }];
    let land!: (row: unknown) => void;
    h.create.mockReturnValue(new Promise((resolve) => (land = resolve)));
    const first = mountNote();
    await first.get("textarea").setValue(doc("one"));
    void first.vm.flush();
    await flushPromises();
    first.unmount();
    const second = mountNote();
    await second.get("textarea").setValue(doc("two"));
    // Named as the recap once it lands, so the database answers it from then on.
    h.claim.mockImplementation(async (_session: string, id: string) => {
      h.fetch.mockResolvedValue({ id, session_id: "s1", content: doc("one") });
      return id;
    });
    const flushed = second.vm.flush();
    land({ id: "new", session_id: "s1", content: doc("one") });
    await flushed;
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(written()).toContain("two");
  });

  it("makes a new note when this one was deleted elsewhere, so ending is not stuck", async () => {
    h.update.mockRejectedValue({ code: "PGRST116" });
    h.create.mockResolvedValue({ id: "new" });
    h.fetch.mockResolvedValue(null);
    const wrapper = mountNote();
    await wrapper.get("textarea").setValue(doc("after"));
    expect(await wrapper.vm.flush()).toEqual({ saved: true, noteId: "new" });
  });

  it.each([
    [{}, true],
    [{ edit: "true" }, false],
  ])("on the note's own page with query %o offers the box: %s", (query, offered) => {
    h.route = { name: "note-detail", params: { id: "n1" }, query };
    expect(mountNote().find("textarea").exists()).toBe(offered);
  });
});
