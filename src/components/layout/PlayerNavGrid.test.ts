import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed } from "vue";
import { describe, expect, it, vi } from "vitest";
import { RouterLinkStub } from "@/test/routerLinkStub";
import { ALL_PLAYER_NAV } from "@/lib/playerNav";
import PlayerNavGrid from "./PlayerNavGrid.vue";
import { useAskUiStore } from "@/stores/ui/ask";

vi.mock("@/composables/ask/useFamiliarAccess", async () => {
  const { computed } = await import("vue");
  return { useCanOpenPlayerFamiliar: () => computed(() => true) };
});
vi.mock("vue-router", () => ({ useRoute: () => ({ path: "/play/journal" }) }));
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));
vi.mock("@/composables/useAppUpdate", () => ({ updateAvailable: false, reloadApp: () => {} }));
vi.mock("@/composables/player/useHearthWaiting", () => ({ useHearthWaiting: () => ({ count: computed(() => 2) }) }));
vi.mock("@/composables/player/usePlayerNavPrefs", () => ({
  usePlayerNavPrefs: () => ({ sortedNav: computed(() => ALL_PLAYER_NAV) }),
}));

const render = () => (setActivePinia(createPinia()),
  mount(PlayerNavGrid, {
    props: { unreadPaths: ["/play"], campaignName: "The Kind Country", characterName: "Bram" },
    global: { stubs: { RouterLink: RouterLinkStub }, directives: { prefetch: {} } },
  }));

describe("PlayerNavGrid", () => {
  // Bug caught: the More sheet showing only a dot for a Hearth that the bar counts (#1437 y5).
  it("shows the Hearth's waiting count", () => {
    expect(render().find('a[href="/play"] [data-testid="waiting-count"]').text()).toBe("2");
  });

  // Bug caught: the More sheet staying open over the page just chosen.
  it("closes when a tab is chosen", async () => {
    const wrapper = render();
    await wrapper.find('a[href="/play/atlas"]').trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  // Bug caught: a phone, whose bar has no Familiar button, with no way in, or the sheet left over the Familiar.
  it("opens the Familiar and shuts itself", async () => {
    const wrapper = render();
    await wrapper.find('[data-testid="more-familiar"]').trigger("click");
    expect(useAskUiStore().open).toBe(true);
    expect(wrapper.emitted("close")).toHaveLength(1);
  });
});
