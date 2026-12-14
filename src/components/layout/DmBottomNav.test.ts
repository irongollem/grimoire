// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, effectScope, h, type EffectScope } from "vue";

const state = await vi.hoisted(async () => {
  const { reactive } = await import("vue");
  return {
    route: reactive({ path: "/" }),
    app: reactive({ dmMode: "prep" }),
    campaign: reactive<{ activeCampaignId: string | null }>({ activeCampaignId: "c1" }),
  };
});
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => state.campaign }));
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
import { useBarCreate, type BarCreateAction } from "@/composables/useBarCreate";
import { useQuickCreate } from "@/quickCreate/public/useQuickCreate";

const quickCreate = useQuickCreate();
let lent: EffectScope | null = null;
function lend(action: BarCreateAction) {
  lent = effectScope();
  lent.run(() => useBarCreate(action));
}

const Sheet = defineComponent({ name: "DmNavMoreSheet", props: ["open"], emits: ["update:open", "edit-bar"], setup: () => () => h("div") });

const mountNav = () =>
  mount(DmBottomNav, {
    global: { stubs: { DmNavMoreSheet: Sheet, DiceRoller: true, RouterLink: true }, directives: { prefetch: {} } },
  });

describe("DmBottomNav", () => {
  beforeEach(() => {
    state.route.path = "/";
    state.app.dmMode = "prep";
    state.campaign.activeCampaignId = "c1";
    quickCreate.close();
    quickCreate.remember("npc");
  });
  afterEach(() => {
    lent?.stop();
    lent = null;
  });

  const pressPlus = async () => {
    const wrapper = mountNav();
    await wrapper.get('button[aria-label="Create"]').trigger("click");
    return wrapper;
  };

  // Bug caught: "+" on a page with nothing of its own opening the More grid instead of the sheet.
  it("opens the sheet on the last type where the page lends nothing", async () => {
    quickCreate.remember("quest");
    const wrapper = await pressPlus();
    expect(quickCreate.request.value).toEqual({ type: "quest", fullForm: null });
    expect(wrapper.getComponent(Sheet).props("open")).toBe(false);
  });

  // Bug caught: a sheet opened with no campaign to file the record under.
  it("opens More instead when there is no campaign", async () => {
    state.campaign.activeCampaignId = null;
    const wrapper = await pressPlus();
    expect(quickCreate.request.value).toBeNull();
    expect(wrapper.getComponent(Sheet).props("open")).toBe(true);
  });

  // Bug caught: "+" on a quick page leaving for the full form, or "Full form" losing the page's own create.
  it("opens the sheet on a quick page and keeps the page's create as its full form", async () => {
    const run = vi.fn();
    lend({ label: "New Note", run, quick: "note" });
    await pressPlus();
    expect(run).not.toHaveBeenCalled();
    expect(quickCreate.request.value?.type).toBe("note");
    expect(quickCreate.request.value?.fullForm).toBe(run);
  });

  // Bug caught: a quick page with no campaign filing a record that belongs to every campaign.
  it("keeps the sheet shut on a quick page with no campaign", async () => {
    state.campaign.activeCampaignId = null;
    lend({ label: "New Location", run: vi.fn(), quick: "location" });
    const wrapper = await pressPlus();
    expect(quickCreate.request.value).toBeNull();
    expect(wrapper.getComponent(Sheet).props("open")).toBe(true);
  });

  // Bug caught: "+" on a page the sheet does not cover opening the sheet over its own create.
  it("runs the page's create where the sheet does not cover it", async () => {
    const run = vi.fn();
    lend({ label: "New Set", run });
    await pressPlus();
    expect(run).toHaveBeenCalledTimes(1);
    expect(quickCreate.request.value).toBeNull();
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
