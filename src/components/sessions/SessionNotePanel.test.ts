// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { NO_PLAN } from "@/test/sessionPlan";

const h = vi.hoisted(() => ({ notes: [] as unknown[] }));
vi.mock("@/composables/notes/useNotes", async () => {
  const { ref } = await import("vue");
  return { useNotes: () => ({ data: ref(h.notes) }), useUpdateNote: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }) };
});
vi.mock("@/composables/sessions/useRecapNote", () => ({ useClaimRecapNote: () => vi.fn() }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: String }) }));

import SessionNotePanel from "./SessionNotePanel.vue";

const note = (id: string, session_id: string | null) => ({ id, session_id, title: id, content: null });

describe("SessionNotePanel", () => {
  // Bug caught (#1437): the panel showed the first note linked to the session, and every other one was shown nowhere.
  it("shows the pointed note and lists the others written that session", () => {
    h.notes = [note("shop list", "s1"), note("the recap", "s1"), note("elsewhere", "s2")];
    const session = { id: "s1", number: 7, title: null, ...NO_PLAN, recap_note_id: "the recap" } as never;
    const wrapper = mount(SessionNotePanel, {
      props: { session },
      global: {
        stubs: {
          HearthSection: { props: ["title"], template: "<section><h2>{{ title }}</h2><slot /></section>" },
          EntityListRow: { props: ["title"], template: '<li class="also">{{ title }}</li>' },
          RichTextViewer: true,
          AppButton: true,
        },
      },
    });
    expect(wrapper.get("p").text()).toBe("the recap");
    expect(wrapper.findAll(".also").map((row) => row.text())).toEqual(["shop list"]);
  });
});
