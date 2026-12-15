// @vitest-environment happy-dom
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppButton from "@/components/common/controls/AppButton.vue";
import { usePlayerUiStore } from "@/stores/ui/player";
import PlayerTopBar from "./PlayerTopBar.vue";

vi.mock("vue-router", () => ({ useRoute: () => ({ meta: {}, name: "play-journal" }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/stores/calendar", () => ({ useCalendarStore: () => ({ adapter: null }) }));
vi.mock("@/lib/calendar/gameDate", () => ({ campaignDateLabel: () => null }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({
  usePlayerSessionState: () => ({ data: ref({ isRunning: true, startedAt: null, number: 4 }) }),
  formatSessionElapsed: () => "",
}));

beforeEach(() => setActivePinia(createPinia()));

const bar = (anyRunning: boolean) =>
  shallowMount(PlayerTopBar, {
    props: { campaignName: "The Kind Country", characterName: null, anyRunning, needsRoll: false },
    global: { renderStubDefaultSlot: true },
  });

describe("PlayerTopBar", () => {
  it("drops the session chip while a fight runs, so the bar never shows two live lights", () => {
    expect(bar(false).text()).toContain("Session 4 live");
    expect(bar(true).text()).not.toContain("Session 4 live");
  });

  it("opens and shuts the encounter panel from the tablet Live pill", async () => {
    // The phone pill is a link (`to`); the tablet one is the toggle.
    const toggle = bar(true)
      .findAllComponents(AppButton)
      .find((b) => b.attributes("class")?.includes("md:flex") && !b.props("to"));
    await toggle!.trigger("click");
    expect(usePlayerUiStore().encounterPanelOpen).toBe(true);
    await toggle!.trigger("click");
    expect(usePlayerUiStore().encounterPanelOpen).toBe(false);
  });
});
