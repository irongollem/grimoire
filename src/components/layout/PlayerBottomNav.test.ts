import { mount } from "@vue/test-utils";
import { computed, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RouterLinkStub } from "@/test/routerLinkStub";
import { ALL_PLAYER_NAV } from "@/lib/playerNav";
import PlayerBottomNav from "./PlayerBottomNav.vue";

const state = vi.hoisted(() => ({
  count: 0,
  isRunning: false,
  startedAt: [] as Array<() => string | null>,
  order: [] as string[],
}));

vi.mock("vue-router", () => ({ useRoute: () => ({ path: "/play/journal" }) }));
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({
  usePlayerSessionState: () => ({ data: ref({ isRunning: state.isRunning, startedAt: "2026-12-14T18:00:00Z" }) }),
}));
vi.mock("@/composables/player/useHearthWaiting", () => ({
  useHearthWaiting: (startedAt: () => string | null) => {
    state.startedAt.push(startedAt);
    return { count: computed(() => state.count) };
  },
}));
vi.mock("@/composables/player/usePlayerNavPrefs", () => ({
  usePlayerNavPrefs: () => ({
    sortedNav: computed(() => state.order.map((id) => ALL_PLAYER_NAV.find((i) => i.id === id))),
  }),
}));

const render = (unreadPaths: string[] = []) =>
  mount(PlayerBottomNav, {
    props: { showMore: false, unreadPaths },
    global: { stubs: { RouterLink: RouterLinkStub }, directives: { prefetch: {} } },
  });
const hearth = (wrapper: ReturnType<typeof render>) => wrapper.find('a[href="/play"]');
const more = (wrapper: ReturnType<typeof render>) => wrapper.find("button");
const EIGHT = ["hearth", "character", "inventory", "journal", "spells", "calendar", "party", "atlas"];

beforeEach(() => {
  state.count = 0;
  state.isRunning = false;
  state.startedAt = [];
  state.order = EIGHT;
});

describe("PlayerBottomNav waiting badge (#1437)", () => {
  // Bug caught: the badge missing, or the plain dot drawn over it.
  it("puts the count on the Hearth in place of its dot, and on no other tab", () => {
    state.count = 3;
    const wrapper = render(["/play", "/play/journal"]);
    expect(hearth(wrapper).find('[data-testid="waiting-count"]').text()).toBe("3");
    expect(hearth(wrapper).find('[aria-label="New"]').exists()).toBe(false);
    expect(wrapper.findAll('[data-testid="waiting-count"]')).toHaveLength(1);
    expect(wrapper.find('a[href="/play/journal"] [aria-label="New"]').exists()).toBe(true);
  });

  // Bug caught: a "0" badge, or the dot for an unanswered table question lost along with it.
  it("keeps the plain dot when nothing is counted", () => {
    const wrapper = render(["/play"]);
    expect(wrapper.find('[data-testid="waiting-count"]').exists()).toBe(false);
    expect(hearth(wrapper).find('[aria-label="New"]').exists()).toBe(true);
  });

  // Bug caught: a player who moved the Hearth behind More hearing nothing of what waits there.
  it("marks More when the Hearth is not pinned", () => {
    state.count = 1;
    expect(more(render()).find('[aria-label="New"]').exists()).toBe(false);
    state.order = [...EIGHT.slice(1), "hearth"];
    expect(more(render()).findAll('[aria-label="New"]')).toHaveLength(2);
  });

  // Bug caught: the start time of a session that is over still loading the chat history (#999).
  it.each([
    [false, null],
    [true, "2026-12-14T18:00:00Z"],
  ])("reads loot only while a session runs (running: %s)", (isRunning, expected) => {
    state.isRunning = isRunning;
    render();
    expect(state.startedAt[0]()).toBe(expected);
  });
});
