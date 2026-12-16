// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_PLAYER_NAV } from "@/lib/playerNav";
import { useAppUiStore } from "@/stores/ui/app";
import { useAskUiStore } from "@/stores/ui/ask";
import { RouterLinkStub } from "@/test/routerLinkStub";
import PlayerNavRail from "./PlayerNavRail.vue";

const state = vi.hoisted(() => ({ count: 0, order: [] as string[] }));

vi.mock("vue-router", async (original) => ({
  ...(await original<typeof import("vue-router")>()),
  useRoute: () => ({ path: "/play/journal" }),
}));
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));
vi.mock("@/composables/player/useHearthWaiting", () => ({
  useHearthWaiting: () => ({ count: computed(() => state.count) }),
}));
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

const render = (unreadPaths: string[] = []) =>
  mount(PlayerNavRail, {
    props: { showMore: false, unreadPaths, campaignName: "The Kind Country" },
    global: { stubs: { RouterLink: RouterLinkStub }, directives: { prefetch: {} } },
  });
const moreDot = (wrapper: ReturnType<typeof render>) => wrapper.find('[data-testid="rail-more"] [aria-label="New"]');
const EIGHT = ["hearth", "character", "inventory", "journal", "spells", "calendar", "party", "atlas"];

beforeEach(() => {
  setActivePinia(createPinia());
  state.count = 0;
  playerFamiliar.open = true;
  state.order = EIGHT;
});

describe("PlayerNavRail (#1437 y5)", () => {
  // Bug caught: the rail pinning the phone's four, or every tab, or out of the player's order. TabletHearth: seven, then More.
  it("pins the first seven of the saved order, then More", () => {
    const hrefs = render().findAll("a").map((a) => a.attributes("href"));
    expect(hrefs).toEqual(["/play", "/play/character", "/play/inventory", "/play/journal", "/play/spells", "/play/calendar", "/play/party"]);
  });

  // Bug caught: something new behind More going unannounced, or More marked for a tab already on the rail.
  it("marks More only for an unread tab past the seventh", () => {
    expect(moreDot(render(["/play/journal"])).exists()).toBe(false);
    expect(moreDot(render(["/play/atlas"])).exists()).toBe(true);
  });

  // Bug caught: a player who moved the Hearth behind More hearing nothing of what waits there.
  it("marks More for what waits on a Hearth that is behind it", () => {
    state.count = 2;
    expect(moreDot(render()).exists()).toBe(false);
    state.order = [...EIGHT.slice(1), "hearth"];
    expect(moreDot(render()).exists()).toBe(true);
  });

  // Bug caught: More or Search wired to each other's event, or the mark opening nothing.
  it("asks for the More sheet, the search and the campaigns sheet", async () => {
    const wrapper = render();
    await wrapper.find('[data-testid="rail-more"]').trigger("click");
    expect(wrapper.emitted("open-more")).toHaveLength(1);
    expect(wrapper.emitted("open-search")).toBeUndefined();
    await wrapper.find('[data-testid="rail-search"]').trigger("click");
    expect(wrapper.emitted("open-search")).toHaveLength(1);
    await wrapper.find('button[aria-label="Campaigns, The Kind Country"]').trigger("click");
    expect(useAppUiStore().playerCampaignsOpen).toBe(true);
  });

  // TabletHearth draws "KC" for The Kind Country. Bug caught: the article taking one of the two letters.
  it("marks the campaign by the words that tell it apart", () => {
    expect(render().find('button[aria-haspopup="dialog"]').text()).toBe("KC");
  });
});

// Bugs caught: no way to the Familiar on this nav; a button with no panel behind it outside the player rule.
describe("PlayerNavRail's Familiar button (#1449)", () => {
  it("opens the Familiar, only under the player rule", async () => {
    await render().find('[data-testid="rail-familiar"]').trigger("click");
    expect(useAskUiStore().open).toBe(true);
    playerFamiliar.open = false;
    expect(render().find('[data-testid="rail-familiar"]').exists()).toBe(false);
  });
});
