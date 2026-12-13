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
    route: { name: "dashboard", params: {} as Record<string, string>, query: {} as Record<string, string> },
  };
});
vi.mock("vue-router", () => ({ useRoute: () => h.route }));
vi.mock("@/composables/notes/useNotes", () => ({
  useNotes: () => ({ data: h.notes, isError: h.failed }),
  fetchSessionNote: h.fetch,
  useCreateNote: () => ({ mutateAsync: h.create }),
  useUpdateNote: () => ({ mutateAsync: h.update }),
}));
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
const session = { id: "s1", number: 7, title: null, played_on: "2026-12-13" } as never;
const mountNote = () => mount(SessionSheetNote, { props: { session }, global: { stubs: { AppButton: true } } });

beforeEach(() => {
  h.notes.value = [{ id: "n1", session_id: "s1", content: doc("before") }];
  h.create.mockReset();
  h.update.mockReset();
  h.fetch.mockReset();
  h.fetch.mockResolvedValue(null);
  h.route = { name: "dashboard", params: {}, query: {} };
});

describe("SessionSheetNote", () => {
  it("writes into the note the session already has, not a second one", async () => {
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
    h.create.mockResolvedValue({ id: "new" });
    const wrapper = mountNote();
    await wrapper.get("textarea").setValue(doc("first"));
    expect(await wrapper.vm.flush()).toEqual({ saved: true, noteId: "new" });
    expect(h.create).toHaveBeenCalledWith(expect.objectContaining({ session_id: "s1", content: doc("first") }));
  });

  it("adds to a note another device made, found by session before creating", async () => {
    h.notes.value = [];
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
    const wrapper = mountNote();
    await wrapper.get("textarea").setValue(doc("mine"));
    h.notes.value = [{ id: "n9", session_id: "s1", content: doc("theirs") }];
    await flushPromises();
    await wrapper.vm.flush();
    expect(written()).toContain("theirs");
    expect(written()).toContain("mine");
  });

  it("creates once when the sheet is reopened while the first create is in flight", async () => {
    h.notes.value = [];
    let land!: (row: unknown) => void;
    h.create.mockReturnValue(new Promise((resolve) => (land = resolve)));
    const first = mountNote();
    await first.get("textarea").setValue(doc("one"));
    void first.vm.flush();
    await flushPromises();
    first.unmount();
    const second = mountNote();
    await second.get("textarea").setValue(doc("two"));
    const flushed = second.vm.flush();
    land({ id: "new", session_id: "s1", content: doc("one") });
    await flushed;
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(written()).toContain("two");
  });

  it("makes a new note when this one was deleted elsewhere, so ending is not stuck", async () => {
    h.update.mockRejectedValue({ code: "PGRST116" });
    h.create.mockResolvedValue({ id: "new" });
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
