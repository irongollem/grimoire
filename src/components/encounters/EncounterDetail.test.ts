import { flushPromises, shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import OverflowMenu from "@/components/common/overlays/OverflowMenu.vue";
import EncounterDetail from "./EncounterDetail.vue";
import EncounterCombatants from "./EncounterCombatants.vue";
import StartFightButton from "./StartFightButton.vue";
import EncounterLoot from "./EncounterLoot.vue";
import type { CombatantDef, Encounter } from "@/types/encounter.types";

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  create: vi.fn(),
  push: vi.fn(),
  unshared: false,
  offersEncounters: true,
  openAdvisor: vi.fn(),
  advisor: null as null | { advisor: string; filler: { context: () => unknown; apply?: unknown } },
}));

const none = () => ({ data: ref(undefined), isLoading: ref(false) });
const mutation = (run: (...args: unknown[]) => unknown) => ({ mutateAsync: run, isPending: ref(false) });

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: mocks.push }),
  useRoute: () => ({ query: {} }),
  RouterLink: {},
}));
vi.mock("@/composables/encounters/useEncounters", () => ({
  useCreateEncounter: () => mutation(mocks.create),
  useUpdateEncounter: () => mutation(mocks.update),
  useDeleteEncounter: () => mutation(vi.fn()),
}));
vi.mock("@/composables/monsters/useMonsterIndex", () => ({ useMonsterIndex: () => none() }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({ useMonstersByIds: () => ({ data: ref(new Map()) }) }));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => none() }));
vi.mock("@/composables/encounters/useCompanions", () => ({ useCompanions: () => none() }));
vi.mock("@/composables/encounters/useEncounterDifficulty", () => ({
  useEncounterDifficulty: () => ({ difficulty: ref({ label: "Easy", netXp: 0 }), thresholdTiers: ref([]), enemyEntries: ref([]) }),
}));
vi.mock("@/composables/npcs/useNpcs", () => ({ useNpcs: () => none() }));
vi.mock("@/composables/items/useItemIndex", () => ({ useItemIndex: () => none() }));
vi.mock("@/composables/items/useStoredItemRefs", () => ({ useStoredItemRefs: () => ({ items: ref([]) }) }));
vi.mock("@/composables/dungeon-features/useTraps", () => ({
  useTrapIndex: () => none(),
  useTrapResolver: () => ({ byId: ref(new Map()) }),
}));
vi.mock("@/composables/locations/useLocations", () => ({ useAllLocations: () => none() }));
vi.mock("@/composables/soundboard/useSounds", () => ({ useSounds: () => none() }));
vi.mock("@/composables/soundboard/useSoundboardPlaylists", () => ({ usePlaylists: () => none() }));
vi.mock("@/composables/calendar/useCalendarEvents", () => ({ useEntityCalendarEvents: () => none() }));
vi.mock("@/composables/encounters/useEncounterLive", () => ({
  useRunningEncounters: () => ({ isEncounterRunning: () => false, isEncounterUnderway: () => mocks.unshared }),
}));
vi.mock("@/composables/quests/useQuests", () => ({ useQuestsForEncounter: () => none() }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useUpdateCampaign: () => mutation(vi.fn()) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({}) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({}) }));
vi.mock("@/ai/ask/useAdvisorOpen", () => ({
  useAdvisorOpen: (advisor: string, filler: { context: () => unknown; apply?: unknown }) => {
    mocks.advisor = { advisor, filler };
    return { open: mocks.openAdvisor };
  },
}));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: () => mocks.offersEncounters }) }));
vi.mock("@/composables/encounters/abandonFight", () => ({ abandonFight: vi.fn() }));

const stored = {
  id: "e1",
  name: "Ambush",
  description: null,
  combatants: [],
  factions: [],
  party_member_ids: [],
  companion_ids: [],
  item_ids: [],
  trap_ids: [],
  library_trap_ids: [],
} as unknown as Encounter;

const roster: CombatantDef[] = [
  { id: "s", monster_id: "hob", npc_id: null, count: 3, faction_id: "enemy", custom_name: null },
];

async function mountWithPick(encounter: Encounter | null) {
  const wrapper = shallowMount(EncounterDetail, {
    props: { encounter },
    global: { renderStubDefaultSlot: true },
  });
  wrapper.findComponent(EncounterCombatants).vm.$emit("update:combatants", roster);
  await flushPromises();
  return wrapper;
}
const prepare = (wrapper: Awaited<ReturnType<typeof mountWithPick>>) =>
  wrapper.findComponent(StartFightButton).props("prepare")!();

describe("EncounterDetail: Start fight", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mocks.unshared = false;
    mocks.update.mockResolvedValue(stored);
    mocks.create.mockResolvedValue({ ...stored, id: "new" });
  });

  it("writes the roster the autosave has not reached yet before the fight starts", async () => {
    const wrapper = await mountWithPick(stored);
    expect(mocks.update).not.toHaveBeenCalled();
    await expect(prepare(wrapper)).resolves.toBe("e1");
    expect(mocks.update).toHaveBeenCalledWith({ id: "e1", update: expect.objectContaining({ combatants: roster }) });
    wrapper.unmount();
  });

  it("does not start a fight whose roster could not be saved", async () => {
    mocks.update.mockRejectedValue(new Error("offline"));
    const wrapper = await mountWithPick(stored);
    await expect(prepare(wrapper)).resolves.toBeNull();
    wrapper.unmount();
  });

  it("creates a new encounter once, with its roster, however often it is asked", async () => {
    const wrapper = await mountWithPick(null);
    await expect(Promise.all([prepare(wrapper), prepare(wrapper)])).resolves.toEqual(["new", "new"]);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ combatants: roster }));
    wrapper.unmount();
  });
});

describe("EncounterDetail: loot given away", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mocks.update.mockResolvedValue(stored);
  });

  // Fails if giving some of a stack empties it (or leaves all of it), or if the removal waits for the debounce.
  it("takes only what was given off the loot and saves at once", async () => {
    const wrapper = shallowMount(EncounterDetail, {
      props: { encounter: { ...stored, item_ids: ["rope", "gem", "rope", "rope"] } },
      global: { renderStubDefaultSlot: true },
    });
    wrapper.findComponent(EncounterLoot).vm.$emit("given-item", { id: "rope", count: 2 });
    await flushPromises();
    expect(mocks.update).toHaveBeenCalledWith({ id: "e1", update: expect.objectContaining({ item_ids: ["gem", "rope"] }) });
    wrapper.unmount();
  });
});

describe("EncounterDetail: what the header offers", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.unshared = false;
  });

  const header = (encounter: Encounter) => {
    const wrapper = shallowMount(EncounterDetail, { props: { encounter }, global: { renderStubDefaultSlot: true } });
    const labels = wrapper.findAllComponents({ name: "AppButton" }).map((b) => b.props("label"));
    const start = wrapper.findComponent(StartFightButton).exists();
    wrapper.unmount();
    return { labels, start };
  };

  it("offers Resume, not a second start, on a fight started in private", () => {
    mocks.unshared = true;
    const { labels, start } = header(stored);
    expect(start).toBe(false);
    expect(labels).toEqual(expect.arrayContaining(["Resume", "Restart", "Stop"]));
  });

  it("offers no start on a finished encounter", () => {
    expect(header({ ...stored, is_finished: true }).start).toBe(false);
  });
});

describe("EncounterDetail: Advise on difficulty", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mocks.offersEncounters = true;
  });
  const mountPage = () => shallowMount(EncounterDetail, { props: { encounter: stored }, global: { renderStubDefaultSlot: true } });
  const adviseButton = (w: ReturnType<typeof mountPage>) => w.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === "Advise on difficulty");

  // Bug caught: the button shown for a game system that has no encounters feature (the shelf row hides there too).
  it("is hidden where the game system does not offer encounters", () => {
    mocks.offersEncounters = false;
    expect(adviseButton(mountPage())).toBeUndefined();
  });

  // Bug caught: the button not opening the card, or opening it with no creatures and an Apply with nothing to write.
  it("opens the difficulty card with the encounter's enemy creatures and nothing to apply", async () => {
    const w = mountPage();
    w.findComponent(EncounterCombatants).vm.$emit("update:combatants", [
      ...roster,
      { id: "t", monster_id: "x", npc_id: null, count: 1, faction_id: "players", custom_name: null },
    ]);
    await flushPromises();
    await adviseButton(w)!.vm.$emit("click");
    expect(mocks.openAdvisor).toHaveBeenCalledTimes(1);
    expect(mocks.advisor?.advisor).toBe("encounter-difficulty");
    expect(mocks.advisor?.filler.apply).toBeUndefined();
    expect(mocks.advisor?.filler.context()).toEqual({ creatures: [{ id: "hob", name: "Unknown creature", cr: null, count: 3 }] });
  });
});

// Maintainer, 16 Dec 2026: a row that is known to wrap is handled, not left to wrap. jsdom cannot run the container
// query that picks which menu is on screen, so this tests the wiring: what the narrow menu offers and what it runs.
describe("EncounterDetail: the narrow header's one menu", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mocks.offersEncounters = true;
    mocks.unshared = false;
  });
  const mountPage = () => shallowMount(EncounterDetail, { props: { encounter: stored }, global: { renderStubDefaultSlot: true } });
  const menuById = (w: ReturnType<typeof mountPage>, id: string) => w.findAllComponents(OverflowMenu).find((m) => m.attributes("data-testid") === id)!;
  const narrow = (w: ReturnType<typeof mountPage>) => menuById(w, "encounter-menu-narrow");
  const keys = (w: ReturnType<typeof mountPage>) => (narrow(w).props("items")).map((i) => i.key);

  // Bug caught: a folded action dropped from the menu (nothing may be lost on a narrow header), or the wide menu bloated.
  it("adds Advise, Done and Restart ahead of Mark Done and Delete, and the wide menu keeps only the last two", () => {
    mocks.unshared = true;
    const w = mountPage();
    expect(keys(w)).toEqual(["advise", "done", "restart", "finished", "delete"]);
    expect((menuById(w, "encounter-menu").props("items")).map((i) => i.key)).toEqual(["finished", "delete"]);
  });

  // Bug caught: an action offered in the menu in a state where the wide header would not show its button.
  it("offers Restart only while a fight is under way and Advise only where the system offers encounters", () => {
    mocks.offersEncounters = false;
    expect(keys(mountPage())).toEqual(["done", "finished", "delete"]);
  });

  // Bug caught: the menu entry wired to the wrong handler.
  it("runs the advisor from its Advise entry", () => {
    const w = mountPage();
    narrow(w).vm.$emit("select", "advise");
    expect(mocks.openAdvisor).toHaveBeenCalledTimes(1);
  });

  it("leaves the editor from its Done entry", async () => {
    const w = mountPage();
    narrow(w).vm.$emit("select", "done");
    await flushPromises();
    expect(mocks.push).toHaveBeenCalledWith({ query: {} });
  });
});
