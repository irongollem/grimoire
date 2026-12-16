// @vitest-environment happy-dom
import { mount, shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { effectScope } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => vi.fn(() => ({ isRunning: { value: false } })));
const role = vi.hoisted(() => ({ value: "player" }));
vi.mock("vue-router", () => ({ useRoute: () => ({ meta: { title: "Route title" } }) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: session }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get currentRole() { return role.value; } }) }));
vi.mock("@/stores/ui/lookup", () => ({ useLookupUiStore: () => ({}) }));
vi.mock("@/composables/layout/useCanLookUp", () => ({ useCanLookUp: () => ({ value: false }) }));

import AppTopBar from "./AppTopBar.vue";
import { useTopBarTitle } from "@/composables/layout/useTopBarTitle";
import { useAppUiStore } from "@/stores/ui/app";

beforeEach(() => {
  setActivePinia(createPinia());
  role.value = "player";
});

describe("AppTopBar for a player", () => {
  it("reads no session, so a player's page costs no request for the DM's chip", () => {
    shallowMount(AppTopBar);
    expect(session).not.toHaveBeenCalled();
  });
});

describe("AppTopBar title", () => {
  // Bug caught: the dashboard phone bar reading "Campaign Dashboard" in every state.
  it("shows a registered title over the route's, and the route's once it leaves", () => {
    const w = shallowMount(AppTopBar);
    expect(w.find("h1").text()).toBe("Route title");
    const scope = effectScope();
    scope.run(() => useTopBarTitle("At the table"));
    return w.vm.$nextTick().then(async () => {
      expect(w.find("h1").text()).toBe("At the table");
      scope.stop();
      await w.vm.$nextTick();
      expect(w.find("h1").text()).toBe("Route title");
    });
  });
});

describe("AppTopBar chat", () => {
  // Bug caught: the chat dot never reflecting unread messages, or the button not opening chat.
  it("carries the unread dot only while chat has unread, and toggles chat", async () => {
    const appUi = useAppUiStore();
    const w = mount(AppTopBar, { global: { stubs: { LookUpButton: true, SessionControl: true, DmScratchpadToggle: true } } });
    expect(w.find('[data-testid="topbar-chat-unread"]').exists()).toBe(false);
    appUi.chatHasUnread = true;
    await w.vm.$nextTick();
    expect(w.find('[data-testid="topbar-chat-unread"]').exists()).toBe(true);
    const before = appUi.chatOpen;
    await w.find('[data-testid="topbar-chat"]').trigger("click");
    expect(appUi.chatOpen).toBe(!before);
  });

  // Bug caught: the Ask button surviving in the bar next to Look up (Ask folds into Look up).
  it("has no Ask button", () => {
    const w = mount(AppTopBar, { global: { stubs: { LookUpButton: true, SessionControl: true, DmScratchpadToggle: true } } });
    expect(w.findComponent({ name: "AskButton" }).exists()).toBe(false);
  });
});
