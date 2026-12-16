import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerSettingsNavigation from "./PlayerSettingsNavigation.vue";

const state = vi.hoisted(() => ({ order: [] as string[], setNavOrder: vi.fn<(order: string[]) => void>() }));

vi.mock("@/composables/player/usePlayerNavPrefs", () => ({
  usePlayerNavPrefs: () => ({ navOrder: ref(state.order), sortedNav: ref([]), setNavOrder: state.setNavOrder }),
}));

const reset = () =>
  mount(PlayerSettingsNavigation)
    .findAll("button")
    .find((b) => b.text() === "Reset to default");

beforeEach(() => {
  state.order = [];
  state.setNavOrder.mockClear();
});

describe("PlayerSettingsNavigation reset", () => {
  it("offers no reset while the order is the default", () => {
    expect(reset()).toBeUndefined();
  });

  // Bug caught: the reset saving the default list as an order of its own, so the character no longer decides it.
  it("clears the saved order", async () => {
    state.order = ["atlas", "hearth"];
    await reset()?.trigger("click");
    expect(state.setNavOrder).toHaveBeenCalledExactlyOnceWith([]);
  });
});
