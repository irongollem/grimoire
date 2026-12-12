// @vitest-environment jsdom
import { shallowMount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Encounter } from "@/types/encounter.types";
import EncounterSheet from "./EncounterSheet.vue";

const h = vi.hoisted(() => ({ running: false, unshared: false }));
function empty() {
  return { data: ref([]) };
}

vi.mock("vue-router", async (original) => ({
  ...(await original<object>()),
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/composables/encounters/useEncounters", () => ({
  useUpdateEncounter: () => ({ mutateAsync: vi.fn() }),
  useDeleteEncounter: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
}));
vi.mock("@/composables/encounters/useEncounterLive", () => ({ useRunningEncounters: () => ({ isEncounterRunning: () => h.running, isEncounterUnderway: () => h.running || h.unshared }),
}));
vi.mock("@/composables/quests/useQuests", () => ({ useQuestsForEncounter: empty }));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: empty }));
vi.mock("@/composables/party/useParty", () => ({ useParty: empty }));
vi.mock("@/composables/encounters/useCompanions", () => ({ useCompanions: empty }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({ useMonstersByIds: () => ({ data: ref(new Map()) }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useNpcs: empty }));
vi.mock("@/composables/items/useStoredItemRefs", () => ({ useStoredItemRefs: () => ({ find: () => undefined }) }));
vi.mock("@/composables/dungeon-features/useTraps", () => ({ useTrapResolver: () => ({ byId: ref(new Map()) }) }));
vi.mock("@/composables/locations/useLocations", () => ({ useAllLocations: empty }));
vi.mock("@/composables/encounters/useEncounterDifficulty", () => ({
  useEncounterDifficulty: () => ({ difficulty: ref({ label: "Easy" }), thresholdTiers: ref([]), enemyEntries: ref([]) }),
}));
vi.mock("@/composables/currency/useCurrency", () => ({ useCurrency: () => ({ formatCoins: () => "" }) }));

function sheet(is_finished: boolean) {
  const encounter = {
    id: "enc-1", name: "Ambush", is_finished, combatants: [], factions: [], party_member_ids: [], companion_ids: [],
    item_ids: [], trap_ids: [], library_trap_ids: [], reward_currency_pools: [], location_id: null, description: null,
  } as unknown as Encounter;
  return shallowMount(EncounterSheet, { props: { encounter } });
}
const start = (w: ReturnType<typeof sheet>) => w.findComponent({ name: "StartFightButton" });

beforeEach(() => {
  h.running = false;
  h.unshared = false;
});

describe("EncounterSheet Start fight", () => {
  it("starts this encounter", () => {
    expect(start(sheet(false)).props()).toMatchObject({ encounterId: "enc-1", encounterName: "Ambush" });
  });

  it("offers no start on a finished encounter", () => {
    expect(start(sheet(true)).exists()).toBe(false);
  });

  it.each(["running", "unshared"] as const)("offers Resume and Restart, not a second start, while a %s fight is under way", (kind) => {
    h[kind] = true;
    const w = sheet(false);
    expect(start(w).exists()).toBe(false);
    const labels = w.findAllComponents({ name: "AppButton" }).map((b) => b.props("label"));
    expect(labels).toEqual(expect.arrayContaining(["Resume", "Restart", "Stop"]));
  });
});
