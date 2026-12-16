// @vitest-environment jsdom
import { flushPromises, shallowMount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FightRequestError } from "@/lib/encounters/fightWire";
import type { Encounter } from "@/types/encounter.types";
import EncounterSheet from "./EncounterSheet.vue";

const h = vi.hoisted(() => ({ offered: true, openAdvisor: vi.fn(), running: false, unshared: false, abandon: vi.fn(), toastError: vi.fn() }));
vi.mock("@/composables/encounters/abandonFight", () => ({ abandonFight: h.abandon }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: () => Promise.resolve(true) }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: h.toastError, fromError: (_e: unknown, fallback: string) => fallback }) }));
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
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: () => h.offered }) }));
vi.mock("@/ai/ask/useAdvisorOpen", () => ({ useAdvisorOpen: () => ({ open: h.openAdvisor }) }));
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
  h.offered = true;
  h.openAdvisor.mockClear();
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

describe("EncounterSheet Stop and Restart", () => {
  // #1437: a refused command showed only "Couldn't stop the encounter.", never the server's reason.
  it.each([
    ["Stop", "Couldn't stop the encounter."],
    ["Restart", "Couldn't restart the encounter."],
  ])("fails if a refused %s does not say why", async (label, what) => {
    h.running = true;
    h.abandon.mockRejectedValue(new FightRequestError("This fight has ended.", 409));
    const w = sheet(false);
    w.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === label)!.vm.$emit("click");
    await flushPromises();
    expect(h.toastError).toHaveBeenLastCalledWith(`${what} This fight has ended.`);
  });
});

describe("EncounterSheet Advise on difficulty", () => {
  const advise = (w: ReturnType<typeof sheet>) => w.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === "Advise on difficulty");

  // Bug caught: the button only on the editor, so the page a DM lands on from the list cannot open the card.
  it("opens the difficulty card", async () => {
    await advise(sheet(false))!.vm.$emit("click");
    expect(h.openAdvisor).toHaveBeenCalledOnce();
  });

  // Bug caught: the advisor offered to a game system with no encounters feature.
  it("is not drawn where the system does not offer encounters", () => {
    h.offered = false;
    expect(advise(sheet(false))).toBeUndefined();
  });
});
