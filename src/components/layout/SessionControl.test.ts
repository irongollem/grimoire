import { afterEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h } from "vue";

const state = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return { sheetLoaded: false, running: ref(true), startedAt: ref<string | null>(null), pending: ref(false), end: vi.fn(), push: vi.fn() };
});
vi.mock("vue-router", async (orig) => ({ ...(await orig<typeof import("vue-router")>()), useRouter: () => ({ push: state.push }) }));
vi.mock("@/components/sessions/live/SessionSheet.vue", () => {
  state.sheetLoaded = true;
  return {
    __esModule: true,
    default: defineComponent({
      name: "SessionSheet",
      props: ["open", "staleSince"],
      emits: ["end"],
      setup: (props) => () => h("div", { "data-test": "sheet", "data-open": String(props.open), "data-stale": String(props.staleSince) }),
    }),
  };
});
vi.mock("@/composables/sessions/useSessionActions", () => ({
  useSessionActions: () => ({
    session: { value: { id: "s7", number: 7, recap_note_id: null } },
    isRunning: state.running,
    startedAt: state.startedAt,
    pending: state.pending,
    startSession: vi.fn(),
    endSession: state.end,
  }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));

import SessionControl from "./SessionControl.vue";

enableAutoUnmount(afterEach);
afterEach(() => {
  state.end.mockReset();
  state.push.mockReset();
});

const endDialog = { name: "SessionEndDialog", props: ["open", "pending"], emits: ["recap", "plain", "keep"], template: "<i />" };
function mountWithEnd() {
  return mount(SessionControl, { global: { stubs: { SessionStartDialog: true, SessionEndDialog: endDialog } } });
}
async function pressX(wrapper: ReturnType<typeof mountWithEnd>) {
  await wrapper.get('button[aria-label="End session"]').trigger("click");
  await flushPromises();
  return wrapper.findComponent({ name: "SessionEndDialog" });
}

describe("SessionControl running chip", () => {
  it("opens the session sheet, which is not loaded before the first tap", async () => {
    const wrapper = mount(SessionControl, { global: { stubs: { SessionStartDialog: true } } });
    await flushPromises();
    expect(state.sheetLoaded).toBe(false);

    await wrapper.get('[data-test="session-chip"]').trigger("click");
    await vi.dynamicImportSettled();
    await flushPromises();
    expect(wrapper.get('[data-test="sheet"]').attributes("data-open")).toBe("true");
  });

  it.each([
    ["sm", true],
    ["md", false],
  ] as const)("at size %s hides the words on a phone: %s", (size, hidden) => {
    const wrapper = mount(SessionControl, { props: { size }, global: { stubs: { SessionStartDialog: true } } });
    expect(wrapper.get('[data-test="session-chip-label"]').classes().includes("max-md:hidden")).toBe(hidden);
  });

  it("closes the sheet when the session ends elsewhere", async () => {
    const wrapper = mount(SessionControl, { global: { stubs: { SessionStartDialog: true } } });
    await wrapper.get('[data-test="session-chip"]').trigger("click");
    await vi.dynamicImportSettled();
    await flushPromises();
    state.running.value = false;
    await flushPromises();
    expect(wrapper.get('[data-test="sheet"]').attributes("data-open")).toBe("false");
    state.running.value = true;
  });
});

describe("ending from the chip", () => {
  // Bug (#1437): the X ended the session at once, with nothing to take back but a toast.
  it("the X asks and ends nothing", async () => {
    const dialog = await pressX(mountWithEnd());
    expect(dialog.props("open")).toBe(true);
    expect(state.end).not.toHaveBeenCalled();
  });

  it("Keep it running closes the question and ends nothing", async () => {
    const dialog = await pressX(mountWithEnd());
    dialog.vm.$emit("keep");
    await flushPromises();
    expect(dialog.props("open")).toBe(false);
    expect(state.end).not.toHaveBeenCalled();
  });

  it("End without notes ends and goes nowhere", async () => {
    state.end.mockResolvedValue(true);
    const dialog = await pressX(mountWithEnd());
    dialog.vm.$emit("plain");
    await flushPromises();
    expect(state.end).toHaveBeenCalledOnce();
    expect(state.push).not.toHaveBeenCalled();
  });

  it("End and write the recap ends, then opens the recap", async () => {
    state.end.mockResolvedValue(true);
    const dialog = await pressX(mountWithEnd());
    dialog.vm.$emit("recap");
    await flushPromises();
    expect(state.push).toHaveBeenCalledWith({ path: "/notes/new", query: { session: "s7", recap: "1" } });
  });

  // Bug class: navigating to the recap of a session that is still running.
  it("a failed end does not navigate, and the question stays open", async () => {
    state.end.mockResolvedValue(false);
    const dialog = await pressX(mountWithEnd());
    dialog.vm.$emit("recap");
    await flushPromises();
    expect(state.push).not.toHaveBeenCalled();
    expect(dialog.props("open")).toBe(true);
  });
});

describe("a session left running", () => {
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

  // Bug: a session forgotten overnight looked like any live one; the notice is the only hint, and "End it" must ask, not end.
  it("shows the notice past the threshold and its End it opens the question without ending", async () => {
    state.startedAt.value = hoursAgo(30);
    const wrapper = mountWithEnd();
    expect(wrapper.get('[data-test="stale-session-notice"]').text()).toContain("Running since");
    await wrapper.findAll("button").find((b) => b.text() === "End it")?.trigger("click");
    await flushPromises();
    expect(wrapper.findComponent({ name: "SessionEndDialog" }).props("open")).toBe(true);
    expect(state.end).not.toHaveBeenCalled();
    state.startedAt.value = null;
  });

  it("shows no notice for a session within the threshold", () => {
    state.startedAt.value = hoursAgo(1);
    expect(mountWithEnd().find('[data-test="stale-session-notice"]').exists()).toBe(false);
    state.startedAt.value = null;
  });

  // Bug: the notice moved off the phone's bar into the sheet; "End it" there must open the same end question.
  it("the sheet's End it opens the end question and the sheet gets the start time", async () => {
    state.startedAt.value = hoursAgo(30);
    const wrapper = mountWithEnd();
    await wrapper.get('[data-test="session-chip"]').trigger("click");
    await vi.dynamicImportSettled();
    await flushPromises();
    expect(wrapper.get('[data-test="sheet"]').attributes("data-stale")).toBe(state.startedAt.value);
    wrapper.findComponent({ name: "SessionSheet" }).vm.$emit("end");
    await flushPromises();
    expect(wrapper.findComponent({ name: "SessionEndDialog" }).props("open")).toBe(true);
    state.startedAt.value = null;
  });

  // Bug: a phone's bar went four lines tall; sm hides the inline notice at max-md, md (More sheet) keeps it.
  it.each([
    ["sm", true],
    ["md", false],
  ] as const)("at size %s the inline notice is hidden on a phone: %s", (size, hidden) => {
    state.startedAt.value = hoursAgo(30);
    const wrapper = mount(SessionControl, { props: { size }, global: { stubs: { SessionStartDialog: true, SessionEndDialog: endDialog } } });
    expect(wrapper.get('[data-test="stale-session-notice"]').classes().includes("max-md:hidden")).toBe(hidden);
    state.startedAt.value = null;
  });

  // Bug: with the notice off the bar, nothing on the chip said the session was forgotten.
  it("a stale session shows the cue and names the start in the chip's label; a fresh one does not", () => {
    state.startedAt.value = hoursAgo(30);
    const stale = mountWithEnd();
    expect(stale.find('[data-test="stale-cue"]').exists()).toBe(true);
    expect(stale.get('[data-test="session-chip"]').attributes("aria-label")).toContain("Running since");
    state.startedAt.value = hoursAgo(1);
    const fresh = mountWithEnd();
    expect(fresh.find('[data-test="stale-cue"]').exists()).toBe(false);
    state.startedAt.value = null;
  });
});
