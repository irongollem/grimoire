import { afterEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h } from "vue";

const state = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return { sheetLoaded: false, running: ref(true) };
});
vi.mock("@/components/sessions/live/SessionSheet.vue", () => {
  state.sheetLoaded = true;
  return {
    __esModule: true,
    default: defineComponent({
      props: ["open"],
      setup: (props) => () => h("div", { "data-test": "sheet", "data-open": String(props.open) }),
    }),
  };
});
vi.mock("@/composables/sessions/useSessionActions", () => ({
  useSessionActions: () => ({
    session: { value: { number: 7 } },
    isRunning: state.running,
    startedAt: { value: null },
    pending: { value: false },
    startSession: vi.fn(),
    endSession: vi.fn(),
  }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));

import SessionControl from "./SessionControl.vue";

enableAutoUnmount(afterEach);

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
