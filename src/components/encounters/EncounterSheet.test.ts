// @vitest-environment jsdom
import { flushPromises, shallowMount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FightRequestError } from "@/lib/encounters/fightWire";
import type { Encounter } from "@/types/encounter.types";
import OverflowMenu from "@/components/common/overlays/OverflowMenu.vue";
import EncounterSheet from "./EncounterSheet.vue";

const h = vi.hoisted(() => ({ offered: true, openAdvisor: vi.fn(), running: false, unshared: false, abandon: vi.fn(), toastError: vi.fn(), update: vi.fn() }));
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
  useUpdateEncounter: () => ({ mutateAsync: h.update }),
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
  h.update.mockClear();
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

// Maintainer, 16 Dec 2026: on a narrow header the rare actions fold into one menu. jsdom cannot run the container query,
// so this tests the wiring: what the menu offers, in which states, and that each entry runs its button's handler.
describe("EncounterSheet narrow header menu", () => {
  const menu = (w: ReturnType<typeof sheet>) => w.findAllComponents(OverflowMenu).find((m) => m.attributes("data-testid") === "encounter-sheet-menu")!;
  const keys = (w: ReturnType<typeof sheet>) => (menu(w).props("items")).map((i) => i.key);

  // Bug caught: an action lost from the narrow header, or Delete not listed last (it takes the rule above it).
  it("offers Advise, Mark Done, Restart and Delete, Delete last and dangerous", () => {
    h.running = true;
    const w = sheet(false);
    expect(keys(w)).toEqual(["advise", "finished", "restart", "delete"]);
    expect((menu(w).props("items")).at(-1)?.danger).toBe(true);
  });

  // Bug caught: Restart offered with no fight under way, Advise offered where the system has no encounters,
  // and the finished encounter still saying Mark Done.
  it("follows the states of the buttons it replaces", () => {
    h.offered = false;
    const w = sheet(true);
    expect(keys(w)).toEqual(["finished", "delete"]);
    expect((menu(w).props("items"))[0].label).toBe("Reopen");
  });

  it("runs the advisor from Advise", () => {
    menu(sheet(false)).vm.$emit("select", "advise");
    expect(h.openAdvisor).toHaveBeenCalledOnce();
  });

  // Bug caught: the Mark Done entry wired to another handler, or sending the state it already has.
  it("marks a running encounter done, and reopens a finished one", () => {
    menu(sheet(false)).vm.$emit("select", "finished");
    expect(h.update).toHaveBeenLastCalledWith({ id: "enc-1", update: { is_finished: true } });
    menu(sheet(true)).vm.$emit("select", "finished");
    expect(h.update).toHaveBeenLastCalledWith({ id: "enc-1", update: { is_finished: false } });
  });

  it("runs the same restart as its button", async () => {
    h.running = true;
    h.abandon.mockRejectedValue(new FightRequestError("This fight has ended.", 409));
    menu(sheet(false)).vm.$emit("select", "restart");
    await flushPromises();
    expect(h.toastError).toHaveBeenLastCalledWith("Couldn't restart the encounter. This fight has ended.");
  });
});
