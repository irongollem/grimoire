import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h as render } from "vue";

const h = vi.hoisted(() => ({ endSession: vi.fn(), push: vi.fn(), flush: vi.fn() }));
vi.mock("vue-router", () => ({ useRoute: () => ({ fullPath: "/" }), useRouter: () => ({ push: h.push }) }));
vi.mock("@/composables/sessions/useSessionActions", async () => {
  const { ref } = await import("vue");
  return { useSessionActions: () => ({ session: ref({ id: "s1" }), pending: ref(false), endSession: h.endSession }) };
});
vi.mock("@/composables/notes/useNotes", () => ({ useNotes: () => ({ isPending: false }) }));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: { value: [] } }) }));
vi.mock("@/composables/party/useWhoIsHereRows", () => ({
  useWhoIsHereRows: () => ({ summary: { value: { label: "" } }, rows: { value: [] } }),
}));
vi.mock("@/components/sessions/live/SessionSheetNote.vue", () => ({
  default: defineComponent({
    setup: (_props, { expose }) => {
      expose({ flush: h.flush });
      return () => render("div");
    },
  }),
}));

import SessionSheet from "./SessionSheet.vue";

enableAutoUnmount(afterEach);

async function endWithRecap() {
  const wrapper = mount(SessionSheet, {
    props: { open: true, title: "Session 7 live", elapsed: "0:08" },
    global: {
      stubs: {
        AppModal: { name: "AppModal", props: ["panelClass"], template: "<div><slot /></div>" },
        ModalHeader: true,
        SessionSheetMusic: true,
        WhoIsHereList: true,
      },
    },
  });
  await wrapper.get('[data-test="end-with-recap"]').trigger("click");
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  h.endSession.mockReset();
  h.push.mockReset();
  h.flush.mockResolvedValue({ saved: true, noteId: "n1" });
});

describe("End session with recap", () => {
  it("ends through the one end flow, then opens the note the session already has", async () => {
    h.endSession.mockResolvedValue(true);
    await endWithRecap();
    expect(h.endSession).toHaveBeenCalledTimes(1);
    expect(h.push).toHaveBeenCalledWith({ path: "/notes/n1", query: { edit: "true" } });
  });

  it("stays put when the session could not be ended", async () => {
    h.endSession.mockResolvedValue(false);
    await endWithRecap();
    expect(h.push).not.toHaveBeenCalled();
  });

  it("opens a new note, not the Chronicler's card, when the session has none", async () => {
    h.flush.mockResolvedValue({ saved: true, noteId: null });
    h.endSession.mockResolvedValue(true);
    await endWithRecap();
    expect(h.push).toHaveBeenCalledWith({ path: "/notes/new", query: { session: "s1", recap: "1" } });
  });

  it("keeps the session running and says why when the note cannot be saved", async () => {
    h.flush.mockResolvedValue({ saved: false, noteId: null });
    const wrapper = await endWithRecap();
    expect(h.endSession).not.toHaveBeenCalled();
    expect(wrapper.get('[role="alert"]').text()).toContain("still running");
  });

  // A bare dvh cap ignores the room the keyboard leaves, so the panel runs off the top of the screen.
  it("never grows past the room its container leaves", async () => {
    h.endSession.mockResolvedValue(false);
    const wrapper = await endWithRecap();
    expect(wrapper.getComponent({ name: "AppModal" }).props("panelClass")).toContain("100%");
  });
});

describe("a session left running", () => {
  // Bug: the notice left the phone's top bar for the sheet; if the sheet did not draw it or End it did not emit, a stale session could not be ended from a phone.
  it("shows the notice and End it asks the chip to open the end question", async () => {
    const wrapper = mount(SessionSheet, {
      props: { open: true, title: "Session 7 live", elapsed: "30:00", staleSince: "2026-12-13T23:10:00Z" },
      global: { stubs: { AppModal: { props: ["panelClass"], template: "<div><slot /></div>" }, ModalHeader: true, SessionSheetMusic: true, WhoIsHereList: true } },
    });
    expect(wrapper.get('[data-test="stale-session-notice"]').text()).toContain("Running since");
    await wrapper.findAll("button").find((b) => b.text() === "End it")?.trigger("click");
    expect(wrapper.emitted("end")).toHaveLength(1);
    expect(h.endSession).not.toHaveBeenCalled();
  });

  it("draws no notice without staleSince", () => {
    const wrapper = mount(SessionSheet, {
      props: { open: true, title: "Session 7 live", elapsed: "0:08" },
      global: { stubs: { AppModal: { props: ["panelClass"], template: "<div><slot /></div>" }, ModalHeader: true, SessionSheetMusic: true, WhoIsHereList: true } },
    });
    expect(wrapper.find('[data-test="stale-session-notice"]').exists()).toBe(false);
  });
});
