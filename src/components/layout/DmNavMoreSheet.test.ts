// @vitest-environment happy-dom
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

const app = await vi.hoisted(async () => (await import("vue")).reactive({ dmMode: "prep" }));
vi.mock("vue-router", () => ({ useRoute: () => ({ path: "/" }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => app }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: false, isAppAdmin: false }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c" }) }));
vi.mock("@/stores/scratchpad", () => ({ useScratchpadStore: () => ({ toggle: vi.fn() }) }));
vi.mock("@/composables/nav/useVisibleNav", () => ({ useVisibleNav: () => ({ groups: { value: [] } }) }));
vi.mock("@/composables/billing/useSubscription", () => ({ useSubscription: () => ({ isPro: { value: false } }) }));
vi.mock("@/composables/account/useDiscordInvite", () => ({ useDiscordInvite: () => ({ url: { value: "" }, visible: { value: false } }) }));
vi.mock("@/composables/usePwaInstall", () => ({ usePwaInstall: () => ({ canInstall: { value: false }, hasNativePrompt: { value: false }, install: vi.fn() }) }));
vi.mock("@/composables/useAppUpdate", () => ({ updateAvailable: { value: false }, reloadApp: vi.fn() }));
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));
vi.mock("@/composables/useBreakpoint", () => ({ useAbove: () => ({ value: false }), useIsTouch: () => ({ value: false }) }));
vi.mock("./SessionRail.vue", () => ({ default: { render: () => null } }));
vi.mock("./ModeToggle.vue", () => ({ default: { render: () => null } }));
vi.mock("@/components/layout/CampaignSwitcher.vue", () => ({ default: { render: () => null } }));

import DmNavMoreSheet from "./DmNavMoreSheet.vue";

enableAutoUnmount(afterEach);

const open = async () => {
  const wrapper = mount(DmNavMoreSheet, { props: { open: true }, attachTo: document.body, global: { directives: { prefetch: {} } } });
  await flushPromises();
  return wrapper;
};
const body = () => new DOMWrapper(document.body);

describe("DmNavMoreSheet", () => {
  // Bug caught: "Edit bar" leaves this sheet open under the editor.
  it("closes itself and asks for the bar editor", async () => {
    const wrapper = await open();
    await body().get('[data-test="edit-bar"]').trigger("click");
    expect(wrapper.emitted("update:open")).toEqual([[false]]);
    expect(wrapper.emitted("edit-bar")).toHaveLength(1);
  });

  // Bug caught: More opens nothing on a touch tablet, where the bar shows above md.
  it("stays visible wherever the bar is", async () => {
    await open();
    expect(body().get('[role="dialog"]').classes()).toContain("sidenav:hidden");
  });

  // Bug caught: the hint about the table bar shows while that bar is already up.
  it("says when the table bar shows, in prep only", async () => {
    app.dmMode = "prep";
    await open();
    expect(body().text()).toContain("The table bar shows while a session runs.");
    app.dmMode = "play";
    await flushPromises();
    expect(body().text()).not.toContain("The table bar shows while a session runs.");
  });
});
