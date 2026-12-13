// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import RunnerSpawnPanel from "./RunnerSpawnPanel.vue";
import { TEST_RUN } from "@/composables/encounters/useTestRun";
import { useMadeUpDraftStore } from "@/stores/ui/madeUpDraft";
import { sourceLabel } from "@/lib/library/sourceLabel";
import type { Monster } from "@/types/monster.types";

const mocks = vi.hoisted(() => ({
  store: {
    encounterId: "e1" as string | null,
    factions: [{ id: "enemy", name: "Enemies" }],
    availableMonsters: [] as Monster[],
    availableNpcs: [] as Array<{ id: string; name: string; stat_block: object | null }>,
    addMonster: vi.fn(),
    addNpc: vi.fn(),
    addMadeUp: vi.fn(),
    addSavedMonster: vi.fn(),
  },
  campaign: { isAiEnabled: false, activeCampaignId: "c1" },
  insert: vi.fn(),
  ensureAiNotice: vi.fn(),
  load: vi.fn(),
  toastError: vi.fn(),
  offBook: [] as { source: string; source_title: string | null }[],
  enable: vi.fn(),
}));

vi.mock("@/stores/encounterRun", () => ({ useEncounterRunStore: () => mocks.store }));
vi.mock("@/composables/monsters/useMonsterIndex", () => ({
  useMonsterIndex: () => ({ data: ref([{ id: "srd_owlbear", name: "Owlbear" }, { id: "srd_goblin", name: "Goblin" }]), isLoading: ref(false) }),
}));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({ loadMonstersByIds: mocks.load }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => mocks.campaign }));
vi.mock("@/composables/monsters/useMonsters", () => ({ useCreateMonster: () => ({ mutateAsync: mocks.insert }) }));
vi.mock("@/composables/monsters/useOffBookMatches", () => ({ useOffBookMatches: () => ({ data: ref(mocks.offBook) }) }));
vi.mock("@/composables/library/useEnabledSources", () => ({ useEnableSource: () => ({ mutate: mocks.enable, isPending: ref(false) }) }));
// The real rule, with one book known by title: an unknown key comes back as itself.
vi.mock("@/composables/library/useSourceTitles", () => ({
  useSourceTitles: () => ({ labelFor: (source: string, title: string | null) => sourceLabel(source, title, new Map([["tob", "Tome of Beasts"]])) }),
}));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2024") }) }));
vi.mock("@/composables/ai/useAiUseGate", () => ({ useAiUseGate: () => ({ ensureAiNotice: mocks.ensureAiNotice }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: mocks.toastError, fromError: (_e: unknown, fallback: string) => fallback }),
}));

const owlbear = { id: "srd_owlbear", name: "Owlbear" } as Monster;
const EntityCombobox = {
  name: "EntityCombobox",
  props: ["modelValue", "options", "placeholder"],
  emits: ["update:modelValue"],
  template: "<div />",
};

async function pickAndAdd() {
  const w = mount(RunnerSpawnPanel, { global: { stubs: { EntityCombobox } } });
  await w.findAllComponents({ name: "EntityCombobox" })[0].vm.$emit("update:modelValue", "srd_owlbear");
  await w.findAll("button").find((b) => b.text() === "+ Add")!.trigger("click");
  return w;
}

/** The panel with the real picker, after the DM has typed a name nothing has and clicked away. */
async function searchForNothing(testRun = false) {
  const w = mount(RunnerSpawnPanel, {
    attachTo: document.body,
    global: { provide: testRun ? { [TEST_RUN as symbol]: { active: () => true, sheets: (m: unknown[]) => m } } : {} },
  });
  const search = w.get('input[placeholder="Search monsters…"]');
  await search.setValue("bandit captain");
  await search.trigger("blur");
  await new Promise((r) => setTimeout(r, 200));
  return w;
}
const field = (w: Awaited<ReturnType<typeof searchForNothing>>, id: string) =>
  w.get(`[data-testid="made-up-${id}"]`).element as HTMLInputElement;
const familiar = (w: Awaited<ReturnType<typeof searchForNothing>>) =>
  w.findAll("button").find((b) => b.text() === "Ask the Familiar for a match");

beforeEach(() => {
  setActivePinia(createPinia());
  mocks.campaign.isAiEnabled = false;
  mocks.insert.mockReset();
  mocks.ensureAiNotice.mockReset();
  mocks.store.addMadeUp.mockReset();
  mocks.store.addSavedMonster.mockReset();
  mocks.store.availableNpcs = [];
  mocks.store.encounterId = "e1";
  mocks.store.availableMonsters = [];
  mocks.store.addMonster.mockReset();
  mocks.store.addNpc.mockReset();
  mocks.load.mockReset();
  mocks.toastError.mockReset();
  mocks.offBook = [];
  mocks.enable.mockReset();
});

describe("RunnerSpawnPanel", () => {
  it("still adds the monster when the tools sheet closes before its row has loaded (the spawn was dropped)", async () => {
    let resolve!: (rows: Map<string, Monster>) => void;
    mocks.load.mockReturnValue(new Promise((r) => (resolve = r)));
    const w = await pickAndAdd();
    w.unmount();
    resolve(new Map([["srd_owlbear", owlbear]]));
    await vi.waitFor(() => expect(mocks.store.addMonster).toHaveBeenCalledWith("srd_owlbear", "enemy", 1));
    expect(mocks.store.availableMonsters).toContain(owlbear);
  });

  it("adds nothing when the fight ended while the row was loading", async () => {
    let resolve!: (rows: Map<string, Monster>) => void;
    mocks.load.mockReturnValue(new Promise((r) => (resolve = r)));
    await pickAndAdd();
    mocks.store.encounterId = null;
    resolve(new Map([["srd_owlbear", owlbear]]));
    await new Promise((r) => setTimeout(r));
    expect(mocks.store.addMonster).not.toHaveBeenCalled();
  });

  it("says so when the monster cannot be found, instead of doing nothing", async () => {
    mocks.load.mockResolvedValue(new Map());
    await pickAndAdd();
    await vi.waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
    expect(mocks.store.addMonster).not.toHaveBeenCalled();
  });

  it("offers an NPC with no stat block, so the DM can still put them in the fight", async () => {
    mocks.store.availableNpcs = [{ id: "n1", name: "Innkeeper", stat_block: null }];
    const w = mount(RunnerSpawnPanel, { global: { stubs: { EntityCombobox } } });
    await w.findAll("button").find((b) => b.text() === "NPC")!.trigger("click");
    const options = w.findAllComponents({ name: "EntityCombobox" })[0].props("options") as { id: string }[];
    expect(options.map((o) => o.id)).toEqual(["n1"]);
  });
});

describe("RunnerSpawnPanel, a search that finds nothing", () => {
  // Bug: no match offered nothing at all, and the typed name was wiped when the DM clicked away from the search.
  it("offers to make the creature, and one press adds one with what a CR 2 creature usually has", async () => {
    const w = await searchForNothing();
    expect(w.text()).toContain("No creature or NPC called “bandit captain”");
    await w.get("form").trigger("submit");
    expect(mocks.store.addMadeUp).toHaveBeenCalledExactlyOnceWith(
      { name: "Bandit Captain", cr: "2", ac: 14, hp: 45, attack: { name: "Attack", kind: "melee", toHit: 4, damage: "2d8+3", damageType: "slashing" } },
      "enemy",
      1,
      null,
    );
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  // Bug: changing the CR overwrote the number the DM had just typed.
  it("refills the untouched numbers on a CR change and keeps the typed one", async () => {
    const w = await searchForNothing();
    await w.get('[data-testid="made-up-hp"]').setValue("80");
    await w.get('[data-testid="made-up-cr"]').setValue("5");
    expect(field(w, "hp").value).toBe("80");
    expect(field(w, "ac").value).toBe("15");
  });

  // Bug: the bestiary row was not written, or a refused insert still put a creature with no row in the fight.
  it("saves to the bestiary first when asked, and adds nothing when that fails", async () => {
    mocks.insert.mockRejectedValueOnce(new Error("refused")).mockResolvedValueOnce({ id: "m1" });
    const w = await searchForNothing();
    await w.get('[data-testid="made-up-save"]').setValue(true);
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(mocks.toastError).toHaveBeenCalled();
    expect(mocks.store.addSavedMonster).not.toHaveBeenCalled();
    expect(mocks.store.addMadeUp).not.toHaveBeenCalled();
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(mocks.store.addSavedMonster).toHaveBeenCalledExactlyOnceWith({ id: "m1" }, "enemy", 1, null);
  });

  // Bug: a rehearsal wrote a real monster into the campaign's bestiary.
  it("cannot save in a test run", async () => {
    const w = await searchForNothing(true);
    expect((w.get('[data-testid="made-up-save"]').element as HTMLInputElement).disabled).toBe(true);
    expect(w.text()).toContain("A test run saves nothing");
  });

  // Bug: a book with no title was offered by its key, a slug the DM cannot read.
  it("offers no switch for a book it cannot name", async () => {
    mocks.offBook = [{ source: "a5e-xyz", source_title: null }];
    const w = await searchForNothing();
    expect(w.findAll("button").some((b) => b.text().startsWith("Switch on"))).toBe(false);
  });

  // Bug: the offered book is switched on under the wrong key, so its creature never turns up in the picker.
  it("switches on the book that has the creature", async () => {
    mocks.offBook = [{ source: "tob", source_title: "Tome of Beasts" }];
    const w = await searchForNothing();
    await w.findAll("button").find((b) => b.text() === "Switch on Tome of Beasts")!.trigger("click");
    expect(mocks.enable).toHaveBeenCalledWith({ source_slug: "tob", source_title: "Tome of Beasts" }, expect.anything());
  });

  // Bug: a campaign with AI off was offered the Familiar.
  it("has no Familiar button with AI off", async () => {
    expect(familiar(await searchForNothing())).toBeUndefined();
  });

  // Bug: the request reached the generator before the DM answered the AI notice.
  it("asks the Familiar only after the AI notice", async () => {
    mocks.campaign.isAiEnabled = true;
    mocks.ensureAiNotice.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const w = await searchForNothing();
    await familiar(w)!.trigger("click");
    await flushPromises();
    expect(useMadeUpDraftStore().request).toBeNull();
    await familiar(w)!.trigger("click");
    await flushPromises();
    expect(useMadeUpDraftStore().request).toEqual({ name: "Bandit Captain", cr: "2" });
  });

  // Bug: what the Familiar wrote went straight into the fight, unchecked, or never reached the form.
  it("puts a delivered creature in the form and adds it only on Add", async () => {
    const w = await searchForNothing();
    useMadeUpDraftStore().deliver({ name: "Red Sash Captain", cr: "3", ac: 17, hp: 52, attack: { name: "Sabre", kind: "melee", toHit: 6, damage: "2d6+4", damageType: "slashing" } }, null);
    await flushPromises();
    expect([field(w, "name").value, field(w, "ac").value, field(w, "attack").value]).toEqual(["Red Sash Captain", "17", "Sabre"]);
    expect(mocks.store.addMadeUp).not.toHaveBeenCalled();
    await w.get("form").trigger("submit");
    expect(mocks.store.addMadeUp.mock.calls[0]?.[0]).toMatchObject({ name: "Red Sash Captain", hp: 52, cr: "3" });
  });
});

/** The panel with the real picker, after the DM picked a creature from its list. */
async function pickFromList(name: string) {
  const w = mount(RunnerSpawnPanel, { attachTo: document.body });
  const search = w.get(".spawn-combobox input");
  await search.setValue(name);
  await search.trigger("keydown.enter");
  return { w, search };
}
const addButton = (w: Awaited<ReturnType<typeof searchForNothing>>) => w.findAll("button").find((b) => b.text() === "+ Add")!;
const tabButton = (w: Awaited<ReturnType<typeof searchForNothing>>, label: string) => w.findAll(".spawn-tab").find((b) => b.text() === label)!;

describe("RunnerSpawnPanel, what the field says is what Add adds", () => {
  // Bug: the field read "owl" while + Add still added the Goblin picked before.
  it("drops the pick when the DM types over it", async () => {
    const { w, search } = await pickFromList("goblin");
    await search.setValue("owl");
    await search.trigger("blur");
    await new Promise((r) => setTimeout(r, 200));
    expect((search.element as HTMLInputElement).value).toBe("owl");
    expect(addButton(w).attributes("disabled")).toBeDefined();
    await addButton(w).trigger("click");
    expect(mocks.load).not.toHaveBeenCalled();
    expect(mocks.store.addMonster).not.toHaveBeenCalled();
    w.unmount();
  });

  // Bug: a monster picked on one tab stayed selected, unseen, on the NPC tab and was added as an NPC id.
  it("drops the pick when the DM changes tab", async () => {
    const { w } = await pickFromList("goblin");
    await tabButton(w, "NPC").trigger("click");
    expect(addButton(w).attributes("disabled")).toBeDefined();
    w.unmount();
  });
});

describe("RunnerSpawnPanel, the Familiar picks a creature the campaign already has", () => {
  // Bug: an existing NPC came back as a made-up copy with no npc_id, so players saw the true name of a disguised NPC.
  it("selects that NPC in the picker, and Add adds the NPC itself", async () => {
    mocks.store.availableNpcs = [{ id: "n1", name: "Innkeeper", stat_block: null }];
    const w = await searchForNothing();
    useMadeUpDraftStore().deliverPick({ kind: "npc", id: "n1", name: "Innkeeper" });
    await flushPromises();
    expect(w.find("form").exists()).toBe(false);
    expect((w.get(".spawn-combobox input").element as HTMLInputElement).value).toBe("");
    expect(w.get(".spawn-combobox input").attributes("placeholder")).toBe("Innkeeper");
    await addButton(w).trigger("click");
    expect(mocks.store.addNpc).toHaveBeenCalledExactlyOnceWith("n1", "enemy", 1);
    expect(mocks.store.addMadeUp).not.toHaveBeenCalled();
    w.unmount();
  });

  it("selects a monster on the monster tab, even from the NPC tab", async () => {
    const w = await searchForNothing();
    await tabButton(w, "NPC").trigger("click");
    useMadeUpDraftStore().deliverPick({ kind: "monster", id: "srd_goblin", name: "Goblin" });
    await flushPromises();
    expect(w.get(".spawn-combobox input").attributes("placeholder")).toBe("Goblin");
    mocks.load.mockResolvedValue(new Map());
    await addButton(w).trigger("click");
    expect(mocks.load).toHaveBeenCalledExactlyOnceWith(["srd_goblin"]);
    w.unmount();
  });
});

describe("Make it now", () => {
  const delivered = {
    name: "Red Sash Captain",
    cr: "2",
    ac: 14,
    hp: 45,
    attack: { name: "Attack", kind: "melee" as const, toHit: 4, damage: "2d8+3", damageType: "slashing" as const },
    provenance: { generatorType: "complication", provider: "p", model: "m", generatedAt: "2026-12-13T00:00:00.000Z", edited: false },
  };
  async function saveIt(w: Awaited<ReturnType<typeof searchForNothing>>) {
    await w.get('[data-testid="made-up-save"]').setValue(true);
    await w.get("form").trigger("submit");
    await flushPromises();
  }

  // Bug: a bow or a thrown knife was written as a melee attack with a 5 ft. reach.
  it("makes a ranged attack when the DM says ranged", async () => {
    const w = await searchForNothing();
    await w.findAll("button").find((b) => b.text() === "Ranged")!.trigger("click");
    await w.get("form").trigger("submit");
    expect(mocks.store.addMadeUp.mock.calls[0]?.[0]).toMatchObject({ attack: { kind: "ranged" } });
  });

  // Bug: a creature the generator named was saved with no AI record.
  it("records where the Familiar's creature came from when it is saved", async () => {
    mocks.insert.mockResolvedValue({ id: "m1" });
    const w = await searchForNothing();
    useMadeUpDraftStore().deliver(delivered, delivered.provenance);
    await flushPromises();
    await saveIt(w);
    expect(mocks.insert.mock.calls[0]?.[0].ai_provenance).toEqual(delivered.provenance);
  });

  // Bug: what the DM rewrote still read as untouched AI output.
  it("marks the record edited once the DM changes the Familiar's creature", async () => {
    mocks.insert.mockResolvedValue({ id: "m1" });
    const w = await searchForNothing();
    useMadeUpDraftStore().deliver(delivered, delivered.provenance);
    await flushPromises();
    await w.get('[data-testid="made-up-hp"]').setValue("80");
    await saveIt(w);
    expect(mocks.insert.mock.calls[0]?.[0].ai_provenance).toMatchObject({ edited: true });
  });

  // Bug: a creature the DM typed was labelled as AI-made.
  it("records no AI provenance for a creature the DM made", async () => {
    mocks.insert.mockResolvedValue({ id: "m1" });
    const w = await searchForNothing();
    await saveIt(w);
    expect(mocks.insert.mock.calls[0]?.[0]).not.toHaveProperty("ai_provenance");
  });

  // Bug: Add did nothing at all when a field could not be read.
  it.each([
    ["initiative", "soon", "Initiative is a whole number, or blank to roll."],
    ["damage", "lots", "Damage is dice or a number, like 2d6+3."],
    ["count", "0", "How many is a whole number, 1 or more."],
  ])("says what is wrong with an unreadable %s, and adds nothing", async (id, value, message) => {
    const w = await searchForNothing();
    expect(w.text()).not.toContain(message);
    await w.get(`[data-testid="made-up-${id}"]`).setValue(value);
    expect(w.text()).toContain(message);
    await w.get("form").trigger("submit");
    expect(mocks.store.addMadeUp).not.toHaveBeenCalled();
  });

  // Bug: a box ticked before the fight became a rehearsal still wrote to the real bestiary.
  it("writes nothing to the bestiary in a test run, ticked or not", async () => {
    const running = ref(false);
    const w = mount(RunnerSpawnPanel, {
      attachTo: document.body,
      global: { provide: { [TEST_RUN as symbol]: { active: () => running.value, sheets: (m: unknown[]) => m } } },
    });
    await w.get(".spawn-combobox input").setValue("bandit captain");
    await w.get('[data-testid="made-up-save"]').setValue(true);
    running.value = true;
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.store.addMadeUp).toHaveBeenCalledOnce();
    w.unmount();
  });

  // Bug: the creature joined whichever fight was open by the time its row was written.
  it("adds nothing when the fight ended while the row was being written", async () => {
    let written!: (row: object) => void;
    mocks.insert.mockReturnValue(new Promise((r) => (written = r)));
    const w = await searchForNothing();
    await saveIt(w);
    mocks.store.encounterId = null;
    written({ id: "m1" });
    await flushPromises();
    expect(mocks.store.addSavedMonster).not.toHaveBeenCalled();
    expect(mocks.store.availableMonsters).toEqual([]);
  });

  // Bug: a second press while saving wrote the creature twice.
  it("writes one row for a double press", async () => {
    mocks.insert.mockReturnValue(new Promise(() => {}));
    const w = await searchForNothing();
    await saveIt(w);
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(mocks.insert).toHaveBeenCalledOnce();
  });
});
