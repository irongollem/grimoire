import { flushPromises, shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import EncounterDetail from "./EncounterDetail.vue";
import EncounterCombatants from "./EncounterCombatants.vue";
import StartFightButton from "./StartFightButton.vue";
import type { CombatantDef, Encounter } from "@/types/encounter.types";

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  create: vi.fn(),
  push: vi.fn(),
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
  useRunningEncounters: () => ({ isEncounterRunning: () => false }),
}));
vi.mock("@/composables/quests/useQuests", () => ({ useQuestsForEncounter: () => none() }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useUpdateCampaign: () => mutation(vi.fn()) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({}) }));
vi.mock("@/composables/campaign/useLootDropChoice", () => ({ useDropItem: () => ({}) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({}) }));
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
