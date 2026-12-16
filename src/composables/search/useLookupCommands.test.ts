import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, reactive, ref } from "vue";
import { useLookupCommands } from "./useLookupCommands";
import { NAV_ITEMS, type NavItem } from "@/lib/nav";

const auth = reactive({ isDM: true });
const campaign = reactive<{ activeCampaignId: string | null }>({ activeCampaignId: "c1" });
const fight = reactive({ started: false, campaignId: "c1" });
const wide = ref(true);
const isRunning = ref(false);
const navItems = ref<NavItem[]>([]);

vi.mock("@/composables/useBreakpoint", () => ({ useAbove: () => wide }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaign }));
vi.mock("@/stores/encounterRun", () => ({ useEncounterRunStore: () => fight }));
vi.mock("@/composables/sessions/useSessionActions", () => ({ useSessionActions: () => ({ isRunning }) }));
vi.mock("@/composables/nav/useVisibleNav", () => ({ useVisibleNav: () => ({ pages: computed(() => navItems.value) }) }));
vi.mock("vue-router", async () => {
  const actual = await vi.importActual<typeof import("vue-router")>("vue-router");
  const { routes } = await import("@/router/routes");
  const router = actual.createRouter({ history: actual.createMemoryHistory(), routes });
  return { ...actual, useRouter: () => router };
});

const query = ref("");
const actionsFor = (text: string) => {
  query.value = text;
  return useLookupCommands(query).actions.value.map((action) => action.label);
};

describe("useLookupCommands", () => {
  beforeEach(() => {
    auth.isDM = true;
    campaign.activeCampaignId = "c1";
    fight.started = false;
    fight.campaignId = "c1";
    wide.value = true;
    isRunning.value = false;
    navItems.value = NAV_ITEMS;
  });

  // Bug caught: a player offered the DM's actions (start the session, new NPC).
  it("offers a player no actions", () => {
    auth.isDM = false;
    fight.started = true;
    expect(["new", "session", "initiative", "quick"].flatMap(actionsFor)).toEqual([]);
  });

  // Bug caught: "Roll initiative" with no fight on, a command with nothing to roll for.
  it("offers initiative only once a fight has started", () => {
    expect(actionsFor("initiative")).toEqual([]);
    fight.started = true;
    expect(actionsFor("initiative")).toEqual(["Roll initiative"]);
  });

  // Bug caught: Look up with no way to the quick-create sheet, or offering it with no campaign to file into.
  it("offers Quick create only with a campaign", () => {
    expect(actionsFor("quick")).toEqual(["Quick create"]);
    campaign.activeCampaignId = null;
    expect(actionsFor("quick")).toEqual([]);
  });

  // Bug caught: the two session commands swapped, or both offered.
  it("offers to start or to end the session, by whether one is live", () => {
    expect(actionsFor("session")).toEqual(["Start session"]);
    isRunning.value = true;
    expect(actionsFor("session")).toEqual(["End session"]);
  });

  // Bug caught: a campaign's pages and actions offered with no campaign to hold them.
  it("drops everything that needs a campaign while none is active", () => {
    campaign.activeCampaignId = null;
    expect(actionsFor("npc")).toEqual([]);
    expect(actionsFor("session")).toEqual([]);
    expect(actionsFor("new monster")).toEqual(["New monster"]);
    query.value = "npcs";
    expect(useLookupCommands(query).pages.value.map((page) => page.to)).not.toContain("/npcs");
  });

  // Bug caught: `/sessions/new` counting as a route because `/sessions/:id` matches it, opening a session called "new".
  it("does not take a record's route for a create route", () => {
    navItems.value = NAV_ITEMS.map((item) => (item.to === "/sessions" ? { ...item, singular: "evening" } : item));
    expect(actionsFor("new evening")).toEqual([]);
  });

  // Bug caught: the route check refusing real /new routes, so no create action ever shows.
  it("finds the create routes in the router", () => {
    expect(actionsFor("new npc")).toEqual(["New NPC"]);
  });

  // Bug caught: the run outlives a campaign switch, so campaign B's Look up rolls campaign A's fight again.
  it("offers no initiative for another campaign's fight", () => {
    fight.started = true;
    fight.campaignId = "other";
    expect(actionsFor("initiative")).toEqual([]);
  });

  // Bug caught: Look up not finding a tab page (Loot tables, Notice boards) because the nav hides its row.
  it("finds a tab page as a page of its own", () => {
    const pagesFor = (text: string) => {
      query.value = text;
      return useLookupCommands(query).pages.value.map((page) => page.to);
    };
    expect(pagesFor("loot")).toContain("/loot-tables");
    expect(pagesFor("notice")).toContain("/notice-boards");
  });

  // Bug caught: the maps list (the Cartographer's only phone door) gone from a phone's Look up.
  it("keeps the Cartographer on a phone", () => {
    wide.value = false;
    query.value = "cartographer";
    expect(useLookupCommands(query).pages.value.map((page) => page.to)).toContain("/cartographer");
  });

  // Bug caught: a phone offered the pages (and their New) that its own navigation leaves out.
  it("leaves desktop-only pages out on a phone", () => {
    const offered = () => {
      query.value = "mint";
      return [...useLookupCommands(query).pages.value, ...useLookupCommands(query).actions.value].map((row) => row.label);
    };
    expect(offered()).toContain("The Mint");
    wide.value = false;
    expect(offered()).toEqual([]);
  });
});
