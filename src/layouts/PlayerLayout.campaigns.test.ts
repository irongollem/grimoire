// @vitest-environment happy-dom
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick, reactive, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerAccountMenu from "@/components/layout/PlayerAccountMenu.vue";
import PlayerEncounterToast from "@/components/layout/PlayerEncounterToast.vue";
import { useAppUiStore } from "@/stores/ui/app";
import { usePlayerUiStore } from "@/stores/ui/player";
import PlayerLayout from "./PlayerLayout.vue";

const route = vi.hoisted(() => ({ current: null as null | { path: string } }));
const fight = vi.hoisted(() => ({
  current: null as null | { state: { value: { is_running: boolean } | null }; loaded: { value: boolean } },
}));

vi.mock("vue-router", () => ({
  useRoute: () => route.current,
  useRouter: () => ({ push: vi.fn() }),
  RouterView: { template: "<div />" },
  RouterLink: { template: "<a><slot /></a>" },
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user: null, membership: null, linkedPartyMemberId: null }) }));
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({ activeCampaignId: "c1", activeCampaign: { name: "The Kind Country" } }),
}));
vi.mock("@/stores/calendar", () => ({ useCalendarStore: () => ({ adapter: null }) }));
vi.mock("@/lib/calendar/gameDate", () => ({ campaignDateLabel: () => null }));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => ({ tablePlay: null }) }));
vi.mock("@/composables/account/useDiscordInvite", () => ({ useDiscordInvite: () => ({ url: ref(""), visible: ref(false) }) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useCampaignById: () => ({ data: ref(undefined) }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([]) }) }));
vi.mock("@/composables/campaign/useCampaignLiveSync", () => ({ useCampaignLiveSync: vi.fn() }));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({ useCampaignPresence: vi.fn() }));
vi.mock("@/composables/player/usePlayerRemovalGuard", () => ({ usePlayerRemovalGuard: vi.fn() }));
vi.mock("@/composables/player/usePlayerUnread", () => ({ usePlayerUnread: () => ({ unreadPaths: ref(new Set()) }) }));
vi.mock("@/composables/encounters/useEncounterLive", () => ({
  usePlayerEncounterLive: () => ({ liveState: fight.current!.state, liveStateLoaded: fight.current!.loaded }),
}));
vi.mock("@/composables/encounters/useNeedsInitiativeRoll", () => ({ useNeedsInitiativeRoll: () => ref(false) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({
  usePlayerSessionState: () => ({ data: ref(undefined) }),
  formatSessionElapsed: () => "",
}));

beforeEach(() => {
  setActivePinia(createPinia());
  route.current = reactive({ path: "/play", meta: {}, matched: [], name: "play" });
  fight.current = { state: ref<{ is_running: boolean } | null>(null), loaded: ref(false) };
});

const shell = () =>
  shallowMount(PlayerLayout, { global: { renderStubDefaultSlot: true, stubs: { PlayerTopBar: false } } });

describe("PlayerLayout's campaigns sheet (#1437 y8)", () => {
  it("opens it from the campaign name in the header, which looked like a switcher and did nothing", async () => {
    const w = shell();
    await w.find('[data-testid="header-campaigns"]').trigger("click");
    expect(useAppUiStore().playerCampaignsOpen).toBe(true);
  });

  it("shuts it when the page changes, so a flag kept in a store cannot reopen it on the next one", async () => {
    shell();
    const appUi = useAppUiStore();
    appUi.playerCampaignsOpen = true;
    route.current!.path = "/play/journal";
    await nextTick();
    expect(appUi.playerCampaignsOpen).toBe(false);
  });
});

describe("PlayerLayout when a fight reaches the player", () => {
  const toastShown = (w: ReturnType<typeof shell>) => w.findComponent(PlayerEncounterToast).props("show");

  it("opens the panel quietly for a fight already running when the page loads", async () => {
    const w = shell();
    fight.current!.state.value = { is_running: true };
    fight.current!.loaded.value = true;
    await nextTick();
    expect(usePlayerUiStore().encounterPanelOpen).toBe(true);
    expect(toastShown(w)).toBe(false);
  });

  it("opens the panel and says so for a fight that starts mid-session", async () => {
    fight.current!.loaded.value = true;
    const w = shell();
    fight.current!.state.value = { is_running: true };
    await nextTick();
    expect(usePlayerUiStore().encounterPanelOpen).toBe(true);
    expect(toastShown(w)).toBe(true);
  });

  it("shuts the panel on leaving the portal, so the store cannot reopen it on a later visit", () => {
    fight.current!.loaded.value = true;
    fight.current!.state.value = { is_running: true };
    const w = shell();
    w.unmount();
    expect(usePlayerUiStore().encounterPanelOpen).toBe(false);
  });
});

describe("PlayerLayout's account menu", () => {
  it("opens from the top bar's menu button", async () => {
    const w = shell();
    await w.find('[data-tour="account-menu"]').trigger("click");
    expect(w.findComponent(PlayerAccountMenu).props("open")).toBe(true);
  });
});
