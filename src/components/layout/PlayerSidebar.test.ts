// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_PLAYER_NAV } from "@/lib/playerNav";
import { useAppUiStore } from "@/stores/ui/app";
import { useAskUiStore } from "@/stores/ui/ask";
import { RouterLinkStub } from "@/test/routerLinkStub";
import PlayerSidebar from "./PlayerSidebar.vue";

const state = vi.hoisted(() => ({ order: [] as string[], folded: false, update: false, reload: vi.fn() }));

vi.mock("vue-router", async (original) => ({
  ...(await original<typeof import("vue-router")>()),
  useRoute: () => ({ path: "/play/journal", meta: {} }),
}));
vi.mock("@/components/brand/BrandLogo.vue", () => ({ default: { template: "<span />" } }));
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));
vi.mock("@/composables/useAppUpdate", () => ({
  get updateAvailable() {
    return ref(state.update);
  },
  reloadApp: state.reload,
}));
vi.mock("@/composables/layout/useSidebarFold", () => ({
  useSidebarFold: () => ({ folded: computed(() => state.folded), toggle: () => {} }),
}));
vi.mock("@/composables/player/useHearthWaiting", () => ({ useHearthWaiting: () => ({ count: computed(() => 0) }) }));
vi.mock("@/composables/player/usePlayerNavPrefs", () => ({
  usePlayerNavPrefs: () => ({
    sortedNav: computed(() => state.order.map((id) => ALL_PLAYER_NAV.find((i) => i.id === id))),
  }),
}));

const playerFamiliar = vi.hoisted(() => ({ open: true }));
vi.mock("@/composables/ask/useFamiliarAccess", async () => {
  const { computed } = await import("vue");
  return { useCanOpenPlayerFamiliar: () => computed(() => playerFamiliar.open) };
});

const render = () =>
  mount(PlayerSidebar, {
    props: { unreadPaths: [], campaignName: "The Kind Country", characterName: "Bram" },
    global: { stubs: { RouterLink: RouterLinkStub }, directives: { prefetch: {} } },
  });
const hrefs = (wrapper: ReturnType<typeof render>) => wrapper.findAll("a").map((a) => a.attributes("href"));
const headings = (wrapper: ReturnType<typeof render>) => wrapper.findAll("nav p").map((p) => p.text());

beforeEach(() => {
  setActivePinia(createPinia());
  // A saved order that puts the foot's tabs first and backwards.
  state.order = ["fallen", "home", "atlas", "hearth", "journal", "calendar"];
  state.folded = false;
  playerFamiliar.open = true;
  state.update = false;
  state.reload.mockClear();
});

describe("PlayerSidebar (#1437 y5)", () => {
  // Bug caught: a "Rules" or "Between sessions" heading over nothing when the campaign has those switched off.
  it("draws no group whose tabs are all gated off", () => {
    expect(headings(render())).toEqual(["Play", "World"]);
  });

  // Bug caught: the saved order reaching the foot, or a foot tab listed a second time among the groups. Desktop: Home, Hall, Settings.
  it.each([false, true])("lists each tab once, saved order in a group and a fixed foot (folded %s)", (folded) => {
    state.folded = folded;
    const links = hrefs(render());
    const tabs = folded ? links : links.slice(1); // Unfolded, the first link is the wordmark.
    expect(tabs).toEqual(["/play", "/play/journal", "/play/atlas", "/play/calendar", "/play/home", "/play/fallen", "/play/settings"]);
  });

  // Bug caught: a sidebar user never being offered the new build the More sheet offers.
  it.each([false, true])("offers the reload only when a new build waits (folded %s)", async (folded) => {
    state.folded = folded;
    expect(render().find('[aria-label="Reload to update"]').exists()).toBe(false);
    state.update = true;
    await render().find('[aria-label="Reload to update"]').trigger("click");
    expect(state.reload).toHaveBeenCalledTimes(1);
  });

  // Bug caught: folding taking the switcher or the search away with the labels.
  it.each([false, true])("keeps the search and the campaigns sheet reachable (folded %s)", async (folded) => {
    state.folded = folded;
    const wrapper = render();
    await wrapper.find('[data-testid="sidebar-search"]').trigger("click");
    expect(wrapper.emitted("open-search")).toHaveLength(1);
    await wrapper.find('[aria-haspopup="dialog"]').trigger("click");
    expect(useAppUiStore().playerCampaignsOpen).toBe(true);
  });
});

// Bugs caught: no way to the Familiar on this nav; a button with no panel behind it outside the player rule.
describe("PlayerSidebar's Familiar button (#1449)", () => {
  it.each([false, true])("opens the Familiar, only under the player rule (folded %s)", async (folded) => {
    state.folded = folded;
    await render().find('[data-testid="sidebar-familiar"]').trigger("click");
    expect(useAskUiStore().open).toBe(true);
    playerFamiliar.open = false;
    expect(render().find('[data-testid="sidebar-familiar"]').exists()).toBe(false);
  });
});
