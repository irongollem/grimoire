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
  };
});
vi.mock("vue-router", () => ({ useRoute: () => ({ name: "dashboard", params: {}, query: {} }) }));
vi.mock("@/composables/notes/useNotes", () => ({
  useNotes: () => ({ data: h.notes, isError: h.failed }),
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
});
