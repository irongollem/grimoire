// @vitest-environment happy-dom
import { enableAutoUnmount, mount, shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick, reactive, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PlayerAccountMenu from "@/components/layout/PlayerAccountMenu.vue";
import PlayerBottomNav from "@/components/layout/PlayerBottomNav.vue";
import PlayerNavGrid from "@/components/layout/PlayerNavGrid.vue";
import PlayerNavRail from "@/components/layout/PlayerNavRail.vue";
import PlayerSidebar from "@/components/layout/PlayerSidebar.vue";
import SideDock from "@/components/layout/SideDock.vue";
import MomentsHost from "@/components/moments/MomentsHost.vue";
import { isMacPlatform } from "@/lib/hotkeys";
import { useLookupUiStore } from "@/stores/ui/lookup";
import PlayerEncounterToast from "@/components/layout/PlayerEncounterToast.vue";
import { useAppUiStore } from "@/stores/ui/app";
import { usePlayerUiStore } from "@/stores/ui/player";
import PlayerLayout from "./PlayerLayout.vue";

const route = vi.hoisted(() => ({ current: null as null | { path: string } }));
const fight = vi.hoisted(() => ({
  current: null as null | { state: { value: { is_running: boolean } | null }; loaded: { value: boolean } },
}));

const seat = vi.hoisted(() => ({ isPlayer: false, playingAs: false }));
const screen = vi.hoisted(() => ({ nav: null as null | { value: "bar" | "rail" | "sidebar" }, phone: false }));
const sidebarFold = vi.hoisted(() => ({ toggle: vi.fn() }));

// These load on first use, and their own imports with them; left real, they are still loading when the file is torn down.
vi.mock("@/components/lookup/PlayerLookupPanel.vue", () => ({ default: { name: "PlayerLookupPanel", template: "<div />" } }));
vi.mock("@/components/player/PlayerEncounterPanel.vue", () => ({ default: { name: "PlayerEncounterPanel", template: "<div />" } }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useIsMobile: () => ref(screen.phone),
}));
vi.mock("@/composables/player/usePlayerNavMode", () => ({ usePlayerNavMode: () => screen.nav }));
vi.mock("@/composables/layout/useSidebarFold", () => ({ useSidebarFold: () => ({ toggle: sidebarFold.toggle, folded: ref(false) }) }));
vi.mock("@/composables/layout/useSideDockOpen", async () => {
  const { computed } = await import("vue");
  return { useSideDockOpen: () => computed(() => false) };
});
vi.mock("vue-router", () => ({
  useRoute: () => route.current,
  useRouter: () => ({ push: vi.fn() }),
  RouterView: { template: "<div />" },
  RouterLink: { template: "<a><slot /></a>" },
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ user: null, membership: null, linkedPartyMemberId: null, isPlayer: seat.isPlayer }),
}));
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({ activeCampaignId: "c1", activeCampaign: { name: "The Kind Country" } }),
}));
vi.mock("@/stores/calendar", () => ({ useCalendarStore: () => ({ adapter: null }) }));
vi.mock("@/lib/calendar/gameDate", () => ({ campaignDateLabel: () => null }));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => ({ tablePlay: null, playingAs: seat.playingAs }) }));
vi.mock("@/composables/account/useDiscordInvite", () => ({ useDiscordInvite: () => ({ url: ref(""), visible: ref(false) }) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useCampaignById: () => ({ data: ref(undefined) }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([]) }) }));
vi.mock("@/composables/campaign/useCampaignLiveSync", () => ({ useCampaignLiveSync: vi.fn() }));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({ useCampaignPresence: vi.fn() }));
vi.mock("@/composables/player/usePlayerRemovalGuard", () => ({ usePlayerRemovalGuard: vi.fn() }));
vi.mock("@/composables/player/usePlayerUnread", () => ({ usePlayerUnread: () => ({ unreadPaths: ref([]) }) }));
vi.mock("@/composables/encounters/useEncounterLive", () => ({
  usePlayerEncounterLive: () => ({ liveState: fight.current!.state, liveStateLoaded: fight.current!.loaded }),
}));
vi.mock("@/composables/encounters/useNeedsInitiativeRoll", () => ({ useNeedsInitiativeRoll: () => ref(false) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({
  usePlayerSessionState: () => ({ data: ref(undefined) }),
  formatSessionElapsed: () => "",
}));

// A shell left mounted keeps its hotkeys bound.
enableAutoUnmount(afterEach);

beforeEach(() => {
  seat.isPlayer = true;
  seat.playingAs = false;
  screen.nav = ref("bar");
  screen.phone = false;
  sidebarFold.toggle.mockClear();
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

  // Bug caught: the panel left open after the fight, an empty "No encounter in progress" column beside the sheet (#1437).
  it("shuts the panel when the fight ends", async () => {
    fight.current!.loaded.value = true;
    fight.current!.state.value = { is_running: true };
    shell();
    await nextTick();
    expect(usePlayerUiStore().encounterPanelOpen).toBe(true);
    fight.current!.state.value = null;
    await nextTick();
    expect(usePlayerUiStore().encounterPanelOpen).toBe(false);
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

describe("PlayerLayout's nav (#1437 y5)", () => {
  const drawn = (w: ReturnType<typeof shell>) => ({
    bar: w.findComponent(PlayerBottomNav).exists(),
    rail: w.findComponent(PlayerNavRail).exists(),
    sidebar: w.findComponent(PlayerSidebar).exists(),
    barSpace: w.find("[data-bar-space]").exists(),
    momentsLifted: w.findComponent(MomentsHost).props("barShown"),
    searchTab: w.findComponent(SideDock).props("lookupDocked"),
  });
  const only = (shown: Partial<ReturnType<typeof drawn>>) => ({
    bar: false,
    rail: false,
    sidebar: false,
    barSpace: false,
    momentsLifted: false,
    searchTab: false,
    ...shown,
  });

  // Bug caught: two navs at once, or a rail or sidebar screen keeping the bar's empty strip under the page.
  it.each([
    ["bar", { bar: true, barSpace: true, momentsLifted: true }],
    ["rail", { rail: true }],
    ["sidebar", { sidebar: true, searchTab: true }],
  ] as const)("wears the %s alone", (nav, shown) => {
    screen.nav = ref(nav);
    expect(drawn(shell())).toEqual(only(shown));
  });

  // Home frame: "No bottom bar until there is a campaign". Bug caught: a new player given a nav of two tabs.
  it.each(["bar", "rail", "sidebar"] as const)("gives a player with no campaign no nav on a %s screen", (nav) => {
    seat.isPlayer = false;
    screen.nav = ref(nav);
    const w = shell();
    expect(drawn(w)).toEqual(only({}));
    expect(w.findComponent(PlayerAccountMenu).props("noCampaign")).toBe(true);
    expect(w.find('[data-testid="header-search"]').exists()).toBe(false);
  });

  // Bug caught: mod+k offering a new player results that all bounce back to Home.
  it("has no mod+k for a player with no campaign", () => {
    seat.isPlayer = false;
    shell();
    press("k");
    expect(useLookupUiStore().open).toBe(false);
  });

  // Bug caught: a DM playing a character at the AI table losing the nav for having no player membership.
  it("keeps the nav for a DM playing a character", () => {
    seat.isPlayer = false;
    seat.playingAs = true;
    expect(drawn(shell()).bar).toBe(true);
  });

  // Bug caught: the More sheet left over a sidebar, which has no More button.
  it("shuts the More sheet when the screen turns into a sidebar one", async () => {
    const mode = ref<"bar" | "rail" | "sidebar">("bar");
    screen.nav = mode;
    const w = mount(PlayerLayout, {
      shallow: true,
      global: { renderStubDefaultSlot: true, stubs: { teleport: true } },
    });
    w.findComponent(PlayerBottomNav).vm.$emit("open-more");
    await nextTick();
    expect(w.findComponent(PlayerNavGrid).exists()).toBe(true);
    mode.value = "sidebar";
    await nextTick();
    expect(w.findComponent(PlayerNavGrid).exists()).toBe(false);
  });

  const press = (key: string, target: HTMLElement = document.body) => {
    const mod = isMacPlatform() ? { metaKey: true } : { ctrlKey: true };
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...mod }));
  };

  // Bug caught: a player's portal with no mod+k, or one that a text field swallows.
  it("opens Search on mod+k pressed in a text field", () => {
    shell();
    const field = document.body.appendChild(document.createElement("input"));
    press("k", field);
    field.remove();
    expect(useLookupUiStore().open).toBe(true);
  });

  // Bug caught: the More sheet left open over the search that was asked for.
  it("shuts the More sheet when Search opens", async () => {
    const w = mount(PlayerLayout, { shallow: true, global: { renderStubDefaultSlot: true, stubs: { teleport: true } } });
    w.findComponent(PlayerBottomNav).vm.$emit("open-more");
    await nextTick();
    press("k");
    await nextTick();
    expect(w.findComponent(PlayerNavGrid).exists()).toBe(false);
  });

  // Bug caught: the bottom bar over a full-screen reader on a phone.
  it("draws no bar on a full-screen phone route", () => {
    screen.phone = true;
    route.current = reactive({ path: "/play/handouts/h1", meta: { fullscreenMobile: true }, matched: [], name: "handout" });
    expect(drawn(shell())).toEqual(only({}));
  });

  // Bug caught: mod+\\ flipping the saved fold on a screen that has no sidebar to fold.
  it.each([
    ["sidebar", 1],
    ["bar", 0],
    ["rail", 0],
  ] as const)("folds the sidebar with mod+backslash on a %s screen %d times", (nav, times) => {
    screen.nav = ref(nav);
    shell();
    press("\\");
    expect(sidebarFold.toggle).toHaveBeenCalledTimes(times);
  });
});
