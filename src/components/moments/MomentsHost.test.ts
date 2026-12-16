import { shallowMount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import MomentsHost from "./MomentsHost.vue";

vi.mock("vue-router", () => ({ useRoute: () => ({ name: "play", meta: {} }) }));
vi.mock("@/composables/useBreakpoint", () => ({ useIsMobile: () => ref(false) }));
vi.mock("@/composables/player/useArrivals", () => ({
  useArrivals: () => ({ queue: ref([]), levelMoment: ref(null), dismissCards: vi.fn(), dismissLevelMoment: vi.fn() }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ isPresenting: false }) }));

const bottom = (barShown: boolean) =>
  shallowMount(MomentsHost, { props: { barShown } }).find<HTMLElement>('[data-testid="moments-cards"]').element.style.bottom;

describe("MomentsHost's cards (#1437 y5)", () => {
  // Bug caught: cards floating a bar's height up on a rail or sidebar screen, or lying under the bar.
  it("stand above the bottom bar only when there is one", () => {
    expect(bottom(false)).toBe("1rem");
    expect(bottom(true)).toContain("4rem");
  });
});
