import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FightSetupDialog from "./FightSetupDialog.vue";
import StartFightButton from "./StartFightButton.vue";
import EncounterPartyLine from "./EncounterPartyLine.vue";
import AutosaveStatus from "@/components/common/feedback/AutosaveStatus.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useCampaignStore } from "@/stores/campaign";
import type { Encounter } from "@/types/encounter.types";

const h = await vi.hoisted(async () => {
  const { ref: vueRef } = await import("vue");
  return {
    push: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    underway: false,
    runningLoaded: vueRef(true),
    encounter: vueRef<unknown>(undefined),
    party: vueRef<{ id: string }[] | undefined>(undefined),
  };
});
const none = () => ({ data: ref(undefined), isLoading: ref(false) });

vi.mock("vue-router", async (importOriginal) => ({ ...(await importOriginal<typeof import("vue-router")>()), useRouter: () => ({ push: h.push }) }));
vi.mock("@/composables/encounters/useEncounterLive", () => ({
  useRunningEncounters: () => ({ isEncounterUnderway: () => h.underway, runningLoaded: h.runningLoaded }),
}));
vi.mock("@/composables/encounters/useEncounters", () => ({
  useEncounter: () => ({ data: h.encounter, isError: ref(false) }),
  useCreateEncounter: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
  useUpdateEncounter: () => ({ mutateAsync: h.update, isPending: ref(false) }),
  useDeleteEncounter: () => ({ mutateAsync: h.remove }),
}));
vi.mock("@/composables/monsters/useMonsterIndex", () => ({ useMonsterIndex: () => none() }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({ useMonstersByIds: () => ({ data: ref(new Map()) }) }));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: h.party, isLoading: ref(false) }) }));
vi.mock("@/composables/encounters/useCompanions", () => ({ useCompanions: () => ({ data: ref([]) }) }));
vi.mock("@/composables/encounters/useEncounterDifficulty", () => ({
  useEncounterDifficulty: () => ({ difficulty: ref({ label: "Easy", netXp: 0 }), thresholdTiers: ref([]), enemyEntries: ref([]) }),
}));
vi.mock("@/composables/npcs/useNpcs", () => ({ useNpcs: () => none() }));
vi.mock("@/composables/dungeon-features/useTraps", () => ({ useTrapResolver: () => ({ byId: ref(new Map()) }) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useUpdateCampaign: () => ({ mutateAsync: vi.fn() }) }));

const stored = (patch: Partial<Encounter> = {}) => ({
  id: "e1", name: "Crypt fight", description: null, location_id: "crypt", combatants: [], factions: [],
  party_member_ids: [], companion_ids: [], party_member_factions: {}, item_ids: [], trap_ids: [], library_trap_ids: [],
  ...patch,
}) as unknown as Encounter;

let wrapper: VueWrapper;
async function open(patch: Partial<Encounter> = {}, madeForThis = false) {
  h.encounter.value = stored(patch);
  wrapper = mount(FightSetupDialog, {
    props: { encounterId: "e1", discardIfEmpty: madeForThis },
    global: {
      stubs: {
        AppModal: { props: ["open"], template: "<div v-if='open'><slot /></div>" },
        EncounterCombatants: { template: "<div><slot name='party' /></div>" },
        EncounterPartyRoster: true,
        PaywallModal: true,
        StartFightSheet: true,
      },
    },
  });
  await flushPromises();
}
const startFight = () => wrapper.findComponent(StartFightButton);

beforeEach(() => {
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "c1";
  vi.clearAllMocks();
  h.underway = false;
  h.runningLoaded.value = true;
  h.party.value = [{ id: "m1" }, { id: "m2" }];
});
afterEach(() => wrapper.unmount());

describe("FightSetupDialog", () => {
  // #1437: the lobby is gone, so a fight not begun is never opened in the runner from here.
  it("sets a fight that has not begun up in place", async () => {
    await open();
    expect(startFight().props("encounterId")).toBe("e1");
    expect(h.push).not.toHaveBeenCalled();
  });

  it("resumes a fight under way in the runner instead", async () => {
    h.underway = true;
    await open();
    expect(h.push).toHaveBeenCalledExactlyOnceWith("/encounters/e1/run");
    expect(startFight().exists()).toBe(false);
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  // Bug caught: deciding before the fights under way are read, which offers to set up a fight already being fought.
  it("decides nothing until the fights under way have been read", async () => {
    h.runningLoaded.value = false;
    await open();
    expect(startFight().exists()).toBe(false);
    h.underway = true;
    h.runningLoaded.value = true;
    await flushPromises();
    expect(h.push).toHaveBeenCalledExactlyOnceWith("/encounters/e1/run");
  });

  // Bug caught: the runner opening on the row as it was, without the heroes the dialog filled in.
  it("writes the draft before the fight starts", async () => {
    await open();
    await startFight().find("button").trigger("click", { shiftKey: true });
    await flushPromises();
    expect(h.update).toHaveBeenCalledWith({ id: "e1", update: expect.objectContaining({ party_member_ids: ["m1", "m2"] }) });
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(h.update.mock.invocationCallOrder[0]).toBeLessThan(h.push.mock.invocationCallOrder[0]!);
  });

  // Bug caught: the heroes the dialog filled in counting as the DM's edit, so a fresh open reads "Unsaved changes".
  it("treats the filled-in heroes as no edit on a fresh open", async () => {
    await open();
    expect(wrapper.findComponent(AutosaveStatus).props("status")).toBe("saved");
    wrapper.unmount();
    await flushPromises();
    expect(h.update).not.toHaveBeenCalled();
  });

  // Bug caught: the default exemption outliving an edit, so the bench is never written, or benching back is not.
  it("writes the heroes once the DM changes them, and again when changed back", async () => {
    vi.useFakeTimers();
    await open();
    const line = wrapper.findComponent(EncounterPartyLine);
    line.vm.$emit("toggle-party-member", "m2");
    await vi.advanceTimersByTimeAsync(2000);
    // Counted, not only matched: the recorded payload holds the draft's own array, which the next toggle changes.
    expect(h.update).toHaveBeenCalledTimes(1);
    line.vm.$emit("toggle-party-member", "m2");
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.update).toHaveBeenCalledTimes(2);
    expect(h.update).toHaveBeenLastCalledWith({ id: "e1", update: expect.objectContaining({ party_member_ids: ["m1", "m2"] }) });
    vi.useRealTimers();
  });

  it("leaves a fight the DM had set up with who it holds", async () => {
    // Creatures and no heroes is a choice the DM made (a fight between monsters), not a fight nobody has set up.
    await open({ combatants: [{ id: "g", monster_id: "hob", npc_id: null, count: 1, faction_id: "enemy", custom_name: null }] });
    await startFight().find("button").trigger("click", { shiftKey: true });
    await flushPromises();
    expect(h.update).not.toHaveBeenCalled();
    expect(h.push).toHaveBeenCalledTimes(1);
  });

  // Bug caught: a quick Start fight on a new fight while the party is still loading, fielding no heroes.
  it("offers no Start fight until the party is known", async () => {
    h.party.value = undefined;
    await open();
    expect(startFight().exists()).toBe(false);
  });

  const close = async () => {
    await wrapper.findAllComponents(AppButton).find((b) => b.props("label") === "Done")!.trigger("click");
    await flushPromises();
  };
  const goblin = { def_id: "d1", monster_id: "goblin", quantity: 1, faction_id: "enemy" };

  // "Start a fight" makes the encounter before the picker opens; left behind it reads "… fight is set here" and counts
  // against the plan's limit.
  it("deletes a fight made for this dialog when it is closed with no creatures", async () => {
    await open({}, true);
    await close();
    expect(h.remove).toHaveBeenCalledWith("e1");
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("keeps a new fight that has creatures", async () => {
    await open({ combatants: [goblin] as unknown as Encounter["combatants"] }, true);
    await close();
    expect(h.remove).not.toHaveBeenCalled();
  });

  it("keeps an empty fight the DM had made before", async () => {
    await open();
    await close();
    expect(h.remove).not.toHaveBeenCalled();
  });
});
