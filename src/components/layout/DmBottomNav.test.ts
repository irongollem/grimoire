// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

const state = await vi.hoisted(async () => {
  const { reactive } = await import("vue");
  return { route: reactive({ path: "/" }), app: reactive({ dmMode: "prep" }) };
});
vi.mock("vue-router", () => ({ useRoute: () => state.route, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/campaign/useTableAccess", () => ({ useTableAccess: () => ({ open: { value: false } }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ currentRole: "dm", user: { id: "a" } }) }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => state.app }));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: () => true }) }));
vi.mock("@/composables/rules/useOptionalRules", async (original) => ({
  ...(await original<typeof import("@/composables/rules/useOptionalRules")>()),
  useOptionalRules: () => ({ data: { value: [] } }),
}));
vi.mock("@/composables/simulacrum/useSimulacrumConfig", () => ({ useSimulacrumConfig: () => ({ mode: { value: "hidden" } }) }));
vi.mock("@/composables/useBreakpoint", () => ({ useAbove: () => ({ value: false }) }));
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));
vi.mock("./DmBarEditor.vue", async () => {
  const vue = await import("vue");
  return { __esModule: true, default: vue.defineComponent({ name: "BarEditorStub", props: ["open"], setup: () => () => vue.h("div") }) };
});

import DmBottomNav from "./DmBottomNav.vue";

const Sheet = defineComponent({ name: "DmNavMoreSheet", props: ["open"], emits: ["update:open", "edit-bar"], setup: () => () => h("div") });

const mountNav = () =>
  mount(DmBottomNav, {
    global: { stubs: { DmNavMoreSheet: Sheet, DiceRoller: true, RouterLink: true }, directives: { prefetch: {} } },
  });

describe("DmBottomNav", () => {
  beforeEach(() => {
    state.route.path = "/";
    state.app.dmMode = "prep";
  });

  it("closes the More sheet when a link inside it leaves the page", async () => {
    const wrapper = mountNav();
    await wrapper.get('[data-test="bar-more"]').trigger("click");
    const sheet = wrapper.getComponent(Sheet);
    expect(sheet.props("open")).toBe(true);
    state.route.path = "/notes/n1";
    await flushPromises();
    expect(sheet.props("open")).toBe(false);
  });

  // Bug caught: Party sits behind More on a phone at the table (#1437 p1).
  it("has Dashboard, Party and Encounters on a phone's table bar", () => {
    state.app.dmMode = "play";
    const labels = mountNav()
      .findAll("nav button")
      .map((button) => button.text());
    expect(labels).toEqual(["Dashboard", "Party", "Encounters", "More"]);
  });

  // Bug caught: the editor opens on top of the More sheet, or does not open at all.
  it("swaps the More sheet for the bar editor", async () => {
    const wrapper = mountNav();
    await wrapper.get('[data-test="bar-more"]').trigger("click");
    const sheet = wrapper.getComponent(Sheet);
    sheet.vm.$emit("edit-bar");
    await flushPromises();
    expect(sheet.props("open")).toBe(false);
    const editor = wrapper.getComponent({ name: "BarEditorStub" });
    expect(editor.props("open")).toBe(true);
    // And it does not stay over the page a link leads to.
    state.route.path = "/notes/n1";
    await flushPromises();
    expect(editor.props("open")).toBe(false);
  });
});
