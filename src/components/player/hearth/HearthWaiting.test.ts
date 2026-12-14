import { mount } from "@vue/test-utils";
import { computed } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HearthWaiting from "./HearthWaiting.vue";

const state = vi.hoisted(() => ({ rest: null as "short" | "long" | null }));

vi.mock("@/composables/player/useHearthWaiting", () => ({
  useHearthWaiting: () => ({
    rows: computed(() => []),
    rest: computed(() => state.rest),
    count: computed(() => (state.rest ? 1 : 0)),
  }),
}));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => ({}) }));

const render = () => mount(HearthWaiting, { props: { startedAt: null }, slots: { cards: '<div data-testid="card">Rest</div>' } });

beforeEach(() => {
  state.rest = null;
});

describe("HearthWaiting", () => {
  // Bug caught: the empty notice taking a phone's first screen from the attacks, or the section hidden with something in it.
  it("says nothing is waiting when nothing is, and only a wider screen shows that", () => {
    const empty = render();
    expect(empty.text()).toContain("Nothing waiting for you.");
    expect(empty.find("section").classes()).toContain("max-md:hidden");
    state.rest = "short";
    expect(render().find("section").classes()).not.toContain("max-md:hidden");
  });

  // Bug caught: "Nothing waiting" printed under a rest card, or the card's slot dropped.
  it("shows the card and its count, not the empty line, when a rest is called", () => {
    state.rest = "long";
    const wrapper = render();
    expect(wrapper.find('[data-testid="card"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain("Nothing waiting for you.");
    expect(wrapper.find("header").text()).toContain("1");
  });
});
