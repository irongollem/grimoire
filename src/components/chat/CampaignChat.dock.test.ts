// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick, ref } from "vue";

const nothing = vi.hoisted(() => () => ({ data: { value: undefined } }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({ ...(await importOriginal<object>()), useAbove: () => ref(true) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: null }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user: null }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({
  loadChatHistory: vi.fn(),
  useCampaignMessages: () => ({ messages: ref([]), unreadMessages: ref([]) }),
}));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({ useCampaignMembers: nothing }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({}) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ postgrestMessage: vi.fn(), useChatSendFailure: () => ({}) }));
vi.mock("@tanstack/vue-query", async (importOriginal) => ({ ...(await importOriginal<object>()), useQueryClient: () => ({}) }));
vi.mock("@/composables/items/usePartyInventory", () => ({ useAddInventoryItem: () => ({}) }));
vi.mock("@/composables/items/useItemsByIds", () => ({ resolveItemById: vi.fn(), useItemsByIds: nothing }));
vi.mock("@/composables/party/useSpeaker", () => ({ useSpeaker: () => ({ speakerName: ref("DM") }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: nothing }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useNpcs: nothing }));
vi.mock("@/composables/campaign/useLootRollClock", () => ({ useLootRollClock: vi.fn() }));
vi.mock("@/composables/ai/useAiUseGate", () => ({ useAiUseGate: () => ({}) }));
vi.mock("@/composables/items/usePurseWrites", () => ({ useAdjustPurse: () => ({}) }));
vi.mock("@/composables/currency/useCurrency", () => ({ useCurrency: () => ({ currency: ref(null) }) }));

import CampaignChat from "./CampaignChat.vue";
import { useAppUiStore } from "@/stores/ui/app";
import { useLookupUiStore } from "@/stores/ui/lookup";

describe("CampaignChat in the dock", () => {
  // Bug caught: the chat unmounting when Look up takes the dock, so a half-written message is lost.
  it("keeps its body while Look up has the dock", async () => {
    setActivePinia(createPinia());
    // The dock's body, which the chat teleports into. A stubbed Teleport would not show a remount.
    const dockBody = document.body.appendChild(Object.assign(document.createElement("div"), { id: "side-dock-body" }));
    const appUi = useAppUiStore();
    appUi.chatOpen = true;
    const w = mount(CampaignChat, { global: { stubs: { ChatPanelContent: true } } });
    await flushPromises();
    const body = dockBody.querySelector("chat-panel-content-stub");
    expect(body).not.toBeNull();
    useLookupUiStore().openPanel();
    appUi.chatOpen = false;
    await nextTick();
    expect(dockBody.querySelector("chat-panel-content-stub")).toBe(body);
    w.unmount();
    dockBody.remove();
  });

  // Bug caught: the bar's Chat button and the edge tab both showing on a phone (two chat doors, one covering the page).
  it("draws no edge tab when hideTab is set, and one when it is not", async () => {
    setActivePinia(createPinia());
    const appUi = useAppUiStore();
    appUi.chatOpen = false;
    const stubs = { ChatPanelContent: true };
    const hidden = mount(CampaignChat, { props: { hideTab: true }, global: { stubs } });
    await flushPromises();
    expect(hidden.find('button[title="Open chat"]').exists()).toBe(false);
    const shown = mount(CampaignChat, { global: { stubs } });
    await flushPromises();
    expect(shown.find('button[title="Open chat"]').exists()).toBe(true);
    hidden.unmount();
    shown.unmount();
  });
});
