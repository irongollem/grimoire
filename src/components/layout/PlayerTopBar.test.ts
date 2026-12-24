// @vitest-environment happy-dom
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppButton from "@/components/common/controls/AppButton.vue";
import { usePlayerUiStore } from "@/stores/ui/player";
import { useAskUiStore } from "@/stores/ui/ask";
import PlayerTopBar from "./PlayerTopBar.vue";

const route = vi.hoisted(() => ({ name: "play-journal", meta: {} as { title?: string; back?: string; backToOrigin?: boolean } }));
const history = vi.hoisted(() => ({ back: null as string | null }));
const fold = vi.hoisted(() => ({ folded: false }));

vi.mock("vue-router", () => ({ useRoute: () => route, useRouter: () => ({ options: { history: { state: history } } }) }));
vi.mock("@/composables/layout/useSidebarFold", async () => {
  const { computed } = await import("vue");
  return { useSidebarFold: () => ({ folded: computed(() => fold.folded), toggle: vi.fn() }) };
});
const playerFamiliar = vi.hoisted(() => ({ open: true }));
vi.mock("@/composables/ask/useFamiliarAccess", async () => {
  const { computed } = await import("vue");
  return { useCanOpenPlayerFamiliar: () => computed(() => playerFamiliar.open) };
});
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/stores/calendar", () => ({ useCalendarStore: () => ({ adapter: null }) }));
const gameDate = vi.hoisted(() => ({ label: null as string | null }));
vi.mock("@/lib/calendar/gameDate", () => ({ campaignDateLabel: () => gameDate.label }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({
  usePlayerSessionState: () => ({ data: ref({ isRunning: true, startedAt: null, number: 4 }) }),
  formatSessionElapsed: () => "",
}));

beforeEach(() => {
  setActivePinia(createPinia());
  route.name = "play-journal";
  route.meta = {};
  history.back = null;
  fold.folded = false;
});

const bar = (anyRunning: boolean) =>
  shallowMount(PlayerTopBar, {
    props: { campaignName: "The Kind Country", characterName: null, anyRunning, needsRoll: false, nav: "bar" },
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

type Nav = "bar" | "rail" | "sidebar" | null;
const render = (nav: Nav) =>
  shallowMount(PlayerTopBar, {
    props: { campaignName: "The Kind Country", characterName: null, anyRunning: false, needsRoll: false, nav },
    global: { renderStubDefaultSlot: true },
  });
const button = (wrapper: ReturnType<typeof render>, label: string) =>
  wrapper.findAllComponents(AppButton).find((b) => b.attributes("tooltip") === label);

describe("PlayerTopBar's way back (#1437 y6)", () => {
  beforeEach(() => {
    route.name = "play-settings";
    route.meta = { title: "Settings" };
  });

  // Bug caught: a player with no campaign, and so no nav, stranded on a page with no way to Home.
  it("leads to Home when there is no nav", () => {
    expect(button(render(null), "Back")?.attributes("to")).toBe("/play/home");
  });

  // Bug caught: a back button on every page of a player who has a nav, or one on Home leading to itself.
  it("draws none with a nav, or on Home itself", () => {
    expect(button(render("bar"), "Back")).toBeUndefined();
    route.name = "play-home";
    expect(button(render(null), "Back")).toBeUndefined();
  });

  // Bug caught: a picker opened from the editor sending a player with no campaign to Character, which bounces them Home.
  it("takes a picker back where it was opened from", () => {
    route.meta = { title: "Choose Species", back: "/play/character", backToOrigin: true };
    history.back = "/play/character/edit?memberId=pool";
    expect(button(render(null), "Back")?.attributes("to")).toBe("/play/character/edit?memberId=pool");
  });

  // Bug caught: a picker opened by a link from outside the app with a way back that leads nowhere it may go.
  it("falls back to a page the player may open when it was opened from nowhere", () => {
    route.meta = { title: "Choose Species", back: "/play/character", backToOrigin: true };
    expect(button(render("bar"), "Back")?.attributes("to")).toBe("/play/character");
    expect(button(render(null), "Back")?.attributes("to")).toBe("/play/home");
  });

  // Bug caught: the fallback overriding a sub-page's own parent.
  it("keeps the page's own way back", () => {
    route.meta = { title: "Choose Species", back: "/play/character" };
    expect(button(render(null), "Back")?.attributes("to")).toBe("/play/character");
  });
});

describe("PlayerTopBar by nav (#1437 y5)", () => {
  // Desktop frame: the sidebar holds the wordmark and the switcher. Bug caught: both drawn twice, or lost without a sidebar.
  it.each([
    ["sidebar", false],
    ["rail", true],
    ["bar", true],
    // No campaign: nothing to name and nothing to switch to.
    [null, false],
  ] as const)("on %s shows the campaigns button: %s", (nav, shown) => {
    expect(render(nav).find('[data-testid="header-campaigns"]').exists()).toBe(shown);
  });

  // Bug caught: folding the sidebar leaving the portal with no wordmark anywhere.
  it("takes the wordmark back while the sidebar is folded", () => {
    const logo = () => render("sidebar").find("brand-logo-stub").exists();
    expect(logo()).toBe(false);
    fold.folded = true;
    expect(logo()).toBe(true);
    expect(render("sidebar").find('[data-testid="header-campaigns"]').exists()).toBe(false);
  });

  // Bug caught: the centred title running over the date beside an unfolded sidebar.
  it("keeps the title in the flow where there is no wordmark, and centres it where there is one", () => {
    route.meta = { title: "Character" };
    const title = (nav: "sidebar" | "rail") => render(nav).find("h1").element.parentElement!.className;
    expect(title("sidebar")).not.toContain("md:absolute");
    expect(title("rail")).toContain("md:absolute");
    fold.folded = true;
    expect(title("sidebar")).toContain("md:absolute");
  });

  // Bugs caught: the date hidden up to xl with no fight to crowd it, or drawn over the centred title.
  it("holds the date back beside a centred title, to xl only during a fight", () => {
    gameDate.label = "1 Sippeting";
    route.meta = { title: "Character" };
    const date = (nav: "sidebar" | "rail", anyRunning: boolean) =>
      shallowMount(PlayerTopBar, {
        props: { campaignName: "The Kind Country", characterName: null, anyRunning, needsRoll: false, nav },
        global: { renderStubDefaultSlot: true },
      })
        .findAll("span")
        .find((s) => s.text() === "1 Sippeting")!
        .classes();
    expect(date("rail", false)).toContain("min-[66rem]:inline-flex");
    expect(date("rail", true)).toContain("xl:inline-flex");
    expect(date("sidebar", true)).toContain("lg:inline-flex");
    gameDate.label = null;
  });

  // Bug caught: a phone with no way into Search, or a second one beside the rail's or the sidebar's.
  it.each([
    ["bar", true],
    // No campaign: nothing it finds is a page the player may open.
    [null, false],
    ["rail", false],
    ["sidebar", false],
  ] as const)("on %s offers Search: %s", (nav, shown) => {
    expect(button(render(nav), "Search") !== undefined).toBe(shown);
  });

  it("asks the layout to open Search", async () => {
    const wrapper = render("bar");
    await button(wrapper, "Search")?.trigger("click");
    expect(wrapper.emitted("open-search")).toHaveLength(1);
  });
});

describe("PlayerTopBar's Familiar button (#1449)", () => {
  // Bugs caught: no way to the Familiar on a phone or with the dock shut; a DM playing a character offered a button with
  // no panel behind it.
  it("opens and shuts the Familiar, and is not drawn outside the player rule", async () => {
    const familiar = button(render("bar"), "Familiar")!;
    await familiar.trigger("click");
    expect(useAskUiStore().open).toBe(true);
    await familiar.trigger("click");
    expect(useAskUiStore().open).toBe(false);
    playerFamiliar.open = false;
    expect(button(render("bar"), "Familiar")).toBeUndefined();
    playerFamiliar.open = true;
    // The rail and the sidebar have their own, beside Search; a second here ran the page's title into the name.
    expect(button(render("rail"), "Familiar")).toBeUndefined();
    playerFamiliar.open = true;
  });
});
