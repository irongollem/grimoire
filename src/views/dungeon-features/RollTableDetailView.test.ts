import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RollTableDetailView from "./RollTableDetailView.vue";
import type { RollTable, RollTableEntry } from "@/types/rollTable.types";

const mocks = vi.hoisted(() => ({
  table: null as RollTable | null,
  others: [] as RollTable[],
  create: vi.fn(async (_row: unknown) => ({})),
  update: vi.fn(async (_row: unknown) => ({})),
  openTable: vi.fn(),
  openNames: vi.fn(),
  route: { params: {} as Record<string, string>, name: "roll-table-detail", query: {} },
  replace: vi.fn(),
  push: vi.fn(),
  idSeen: "unset",
}));

vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenFamiliar: () => ({ value: true, __v_isRef: true }) }));
vi.mock("vue-router", () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ replace: mocks.replace, push: mocks.push }),
}));
vi.mock("@/composables/dungeon-features/useRollTables", () => ({
  // A library slug must never reach the own-table query: it would ask for a uuid column with a slug.
  useRollTable: (id: { value: string }) => {
    mocks.idSeen = id.value;
    return { data: ref(id.value ? mocks.table : null), isLoading: ref(false) };
  },
  useCreateRollTable: () => ({ mutateAsync: mocks.create }),
  useUpdateRollTable: () => ({ mutateAsync: mocks.update }),
  useDeleteRollTable: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/dungeon-features/useTableResolver", () => ({
  useTableResolver: () => ({
    tables: ref(mocks.table ? [mocks.table, ...mocks.others] : []),
    resolve: () => null,
    nameOf: (id: string) => (id === mocks.table?.id ? mocks.table.name : null),
    isLoading: ref(false),
  }),
}));
vi.mock("@/composables/library/useSourceTitles", () => ({ useSourceTitles: () => ({ labelFor: () => null }) }));
vi.mock("@/composables/encounters/useEncounters", () => ({ useEncounters: () => ({ data: ref([]) }) }));
vi.mock("@/composables/tableQuestions/useEntryPictures", () => ({ useEntryPictures: () => ref(new Map()) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock("@/composables/campaign/useCopyEntityToCampaign", () => ({
  useCopyEntityToCampaign: () => ({ copyOpen: ref(false), copyIds: ref([]), openCopy: vi.fn(), onCopied: vi.fn() }),
}));
vi.mock("@/stores/campaign", async () => {
  const { defineStore } = await import("pinia");
  return { useCampaignStore: defineStore("campaign-test", () => ({ activeCampaignId: ref("c1") })) };
});
vi.mock("@/stores/ui/ask", () => ({ useAskUiStore: () => ({ openTable: mocks.openTable, openNames: mocks.openNames }) }));

const ID = "11111111-1111-4111-8111-111111111111";

function entry(n: number, over: Partial<RollTableEntry> = {}): RollTableEntry {
  return { id: `e${n}`, min: n, max: n, label: `Entry ${n}`, encounter_id: null, notes: null, ...over };
}

function table(over: Partial<RollTable> = {}): RollTable {
  return {
    id: ID, user_id: "u", campaign_id: null, name: "Street scene", description: null,
    dice: "1d6", entries: [entry(1, { max: 3 }), entry(4)], tags: [], notes: null,
    ai_provenance: null, players_can_roll: false, created_at: "", updated_at: "", ...over,
  };
}

const SheetStub = {
  props: ["tableId"],
  emits: ["done", "used"],
  template: `<div data-testid="sheet">{{ tableId }}</div>`,
};

/** /roll-tables/:id, or /roll-tables/new with `isNew`, or a library slug with `libraryId`. */
async function mountView(opts: { inlineNew?: boolean; libraryId?: string } = {}) {
  const { createPinia, setActivePinia } = await import("pinia");
  const pinia = createPinia();
  setActivePinia(pinia);
  mocks.route.name = opts.inlineNew ? "roll-table-new" : "roll-table-detail";
  mocks.route.params = opts.inlineNew ? {} : { id: opts.libraryId ?? ID };
  const wrapper = mount(RollTableDetailView, {
    global: {
      plugins: [pinia],
      stubs: {
        LibraryRollTableSheet: SheetStub,
        CopyToCampaignDialog: true, SendTableQuestionDialog: true, TableQuestionsList: true,
        EntityPlacements: true, DmNoteBox: true, CampaignScopeField: true, TagInput: true, EntryRefPicker: true,
        EntityCombobox: true, RouterLink: true,
      },
    },
  });
  await flushPromises();
  return wrapper;
}

type View = Awaited<ReturnType<typeof mountView>>;
const button = (w: View, label: string) => w.findAll("button").find((b) => b.text() === label);
async function press(w: View, label: string) {
  await button(w, label)!.trigger("click");
  await flushPromises();
}
const saved = () => (mocks.update.mock.calls[0][0] as { update: { dice: string | null; entries: RollTableEntry[] } }).update;
const weights = (w: View) => w.findAll("label").filter((l) => l.text().startsWith("Weight")).map((l) => l.get("input"));
const isOff = (w: View, label: string) => (button(w, label)!.element as HTMLButtonElement).disabled
  || button(w, label)!.attributes("aria-disabled") === "true";

beforeEach(() => {
  mocks.table = table();
  mocks.idSeen = "unset";
  mocks.replace.mockClear();
  mocks.push.mockClear();
  mocks.create.mockClear();
  mocks.update.mockClear();
  mocks.openTable.mockClear();
});

describe("RollTableDetailView: die ranges or weights (#1449)", () => {
  it("turns each range into its width as a weight and drops the die, losing no entry", async () => {
    const w = await mountView();
    await press(w, "Edit");
    await press(w, "Weights");
    expect(w.find("select").exists()).toBe(false);
    await press(w, "Save");
    expect(saved().dice).toBeNull();
    expect(saved().entries.map((e) => [e.label, e.weight])).toEqual([["Entry 1", 3], ["Entry 4", 1]]);
  });

  it("turns weights back into ranges on the smallest die and keeps no weight behind", async () => {
    mocks.table = table({ dice: null, entries: [entry(1, { weight: 3 }), entry(2, { weight: 1 })] });
    const w = await mountView();
    await press(w, "Edit");
    await press(w, "Die ranges");
    await press(w, "Save");
    expect(saved().dice).toBe("1d4");
    expect(saved().entries.map((e) => [e.min, e.max])).toEqual([[1, 3], [4, 4]]);
    expect(saved().entries.some((e) => "weight" in e)).toBe(false);
  });

  it("puts an empty table back on a d8", async () => {
    mocks.table = null;
    const w = await mountView({ inlineNew: true });
    await press(w, "Weights");
    await press(w, "Die ranges");
    expect((w.get("select").element as HTMLSelectElement).value).toBe("1d8");
  });

  it("gives a row added to a weighted table a weight of 1", async () => {
    mocks.table = table({ dice: null, entries: [] });
    const w = await mountView();
    await press(w, "Edit");
    await press(w, "Add row");
    expect((weights(w)[0].element as HTMLInputElement).value).toBe("1");
  });

  it("refuses to save or roll while a weight is emptied", async () => {
    mocks.table = table({ dice: null, entries: [entry(1, { weight: 2 })] });
    const w = await mountView();
    await press(w, "Edit");
    await weights(w)[0].setValue("");
    expect(w.text()).toContain('Entry "Entry 1" needs a whole-number weight');
    expect(isOff(w, "Save")).toBe(true);
    expect(isOff(w, "Roll")).toBe(true);
    await press(w, "Save");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("refuses to save an entry that rolls on its own table, and says why under the row", async () => {
    mocks.table = table({ entries: [entry(1, { label: `Nets, {{table:${ID}}}` })] });
    const w = await mountView();
    await press(w, "Edit");
    expect(w.text()).toContain("A table can't roll on itself.");
    expect(isOff(w, "Save")).toBe(true);
    await press(w, "Save");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("stores roll twice on the entry, and no field at all once unticked", async () => {
    mocks.table = table({ entries: [entry(1), entry(2, { roll_twice: true })] });
    const w = await mountView();
    await press(w, "Edit");
    const [first, second] = w.findAll('input[type="checkbox"]');
    await first.setValue(true);
    await second.setValue(false);
    await press(w, "Save");
    expect(saved().entries[0].roll_twice).toBe(true);
    expect("roll_twice" in saved().entries[1]).toBe(false);
  });

  it("shows weights instead of ranges when viewing a weighted table, with the total", async () => {
    mocks.table = table({ dice: null, entries: [entry(1, { weight: 3 }), entry(2, { weight: 5, roll_twice: true })] });
    const w = await mountView();
    expect(w.text()).toContain("weight 3");
    expect(w.text()).toContain("Roll twice");
    expect(w.text()).toContain("Total weight 8 · 2 entries · no die");
  });

  it("forgets unsaved changes on Cancel, so the view does not roll a die nobody saved", async () => {
    const w = await mountView();
    await press(w, "Edit");
    await press(w, "Weights");
    await press(w, "Cancel");
    expect(w.text()).toContain("Roll 1d6");
    expect(w.text()).toContain("die range 1–6");
  });

  it("opens the saved table's card in the Familiar, and offers none before there is a table", async () => {
    const w = await mountView();
    await press(w, "Roll in the Familiar");
    expect(mocks.openTable).toHaveBeenCalledWith(ID);
    mocks.table = null;
    const fresh = await mountView({ inlineNew: true });
    expect(button(fresh, "Roll in the Familiar")).toBeUndefined();
  });
});

function culture(over: Partial<RollTable> = {}): RollTable {
  return table({
    name: "Coastal", dice: null, name_patterns: ["family", "given_short"],
    entries: [
      entry(1, { label: "Gull", slot: "start", concept: "bird", weight: 1 }),
      entry(2, { label: "-wick", slot: "end", concept: "village", weight: 1 }),
    ],
    ...over,
  });
}
const parts = (w: View) => w.findAll("[data-testid='culture-part']");
const saveProblem = (w: View) => w.text();

describe("RollTableDetailView: a name culture (#1449)", () => {
  it("lists its starts and ends with their concepts, and hides the die, ranges and links", async () => {
    mocks.table = culture();
    const w = await mountView();
    expect(w.text()).toContain("Coastal · name parts");
    await press(w, "Edit");
    const [start, end] = parts(w);
    expect((start.findAll("input")[0].element as HTMLInputElement).value).toBe("Gull");
    expect((start.findAll("input")[1].element as HTMLInputElement).value).toBe("bird");
    expect((end.findAll("input")[0].element as HTMLInputElement).value).toBe("-wick");
    expect(w.text()).not.toContain("Rolled as");
    expect(w.find("select").exists()).toBe(false);
  });

  it("adds a start with its concept and saves it trimmed, and deletes a part", async () => {
    mocks.table = culture();
    const w = await mountView();
    await press(w, "Edit");
    await press(w, "Add a start");
    const added = parts(w)[1].findAll("input");
    await added[0].setValue(" Salt ");
    await added[1].setValue("sea");
    await w.findAll("button").find((b) => b.attributes("aria-label") === "Remove part")!.trigger("click");
    await flushPromises();
    await press(w, "Save");
    expect(saved().entries.map((e) => [e.label, e.slot, e.concept])).toEqual([["-wick", "end", "village"], ["Salt", "start", "sea"]]);
    expect(saved().entries.every((e) => e.weight === 1)).toBe(true);
  });

  // Bug caught: Save letting a part through with no concept.
  it("blocks Save while a part has no concept, and says which part", async () => {
    mocks.table = culture();
    const w = await mountView();
    await press(w, "Edit");
    await press(w, "Add a start");
    await parts(w)[1].findAll("input")[0].setValue("Salt");
    expect(saveProblem(w)).toContain('"Salt" needs a concept');
    expect(isOff(w, "Save")).toBe(true);
    await press(w, "Save");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  // Bug caught: the last pattern turning off, leaving a culture with none.
  it("keeps the last pattern on and says so", async () => {
    mocks.table = culture({ name_patterns: ["family"] });
    const w = await mountView();
    await press(w, "Edit");
    await press(w, "Start + End · family");
    expect(w.text()).toContain("A culture needs at least one pattern.");
    await press(w, "Save");
    expect((mocks.update.mock.calls[0][0] as { update: { name_patterns: string[] } }).update.name_patterns).toEqual(["family"]);
  });

  // Bug caught: a culture offered to the players as a question, or rolled as a single syllable.
  it("hides sending it to the table and rolling it; one Build names opens the Name card on it", async () => {
    mocks.table = culture();
    const w = await mountView();
    expect(button(w, "Send to the table")).toBeUndefined();
    expect(button(w, "Roll")).toBeUndefined();
    expect(button(w, "Roll in the Familiar")).toBeUndefined();
    await press(w, "Build names");
    expect(mocks.openNames).toHaveBeenCalledWith(ID);
    expect(mocks.openTable).not.toHaveBeenCalled();
  });

  // Bug caught: a culture offered by the "@" picker of another table's entry, so a table could roll "a syllable" inside its text.
  it("is not offered by the table picker of another table's entries", async () => {
    mocks.table = table();
    mocks.others = [culture({ id: "22222222-2222-4222-8222-222222222222" }), table({ id: "33333333-3333-4333-8333-333333333333", name: "Weather" })];
    const w = await mountView();
    await press(w, "Edit");
    const offered = (w.findComponent({ name: "RollTableEntryRow" }).props("tables") as { options: { id: string }[] }).options.map((o) => o.id);
    mocks.others = [];
    expect(offered).toContain("33333333-3333-4333-8333-333333333333");
    expect(offered).not.toContain("22222222-2222-4222-8222-222222222222");
  });

  // Bug caught: Build names opening a card for a culture that does not exist yet (nothing to pick).
  it("offers Build names disabled until the culture is saved", async () => {
    mocks.table = null;
    const w = await mountView({ inlineNew: true });
    await press(w, "Name culture");
    expect(isOff(w, "Build names")).toBe(true);
  });

  // Bug caught: the Kind choice leaving a new culture with a die, or no patterns.
  it("creates a new culture with no die and the default patterns", async () => {
    mocks.table = null;
    const w = await mountView({ inlineNew: true });
    await press(w, "Name culture");
    expect(w.text()).not.toContain("Rolled as");
    await w.get("input").setValue("Sandreach");
    await press(w, "Create");
    const row = mocks.create.mock.calls[0][0] as { dice: unknown; name_patterns: string[] };
    expect([row.dice, row.name_patterns]).toEqual([null, ["family", "given_short"]]);
  });

  it("offers no Kind choice on a saved table", async () => {
    const w = await mountView();
    await press(w, "Edit");
    expect(button(w, "Name culture")).toBeUndefined();
  });
});

describe("RollTableDetailView: sharing with players (#1449)", () => {
  const offered = (w: View) => w.find('[data-testid="roll-table-share"]').exists();

  // Bug caught: the checkbox offered under General, where the database refuses the flag.
  it("offers sharing on a campaign table and only explains on a General one", async () => {
    mocks.table = table({ campaign_id: "c1" });
    const inCampaign = await mountView();
    await press(inCampaign, "Edit");
    expect(offered(inCampaign)).toBe(true);

    mocks.table = table();
    const general = await mountView();
    await press(general, "Edit");
    expect(offered(general)).toBe(false);
    expect(general.text()).toContain("copy it into a campaign");
  });

  // Bug caught: a table moved to General saved with the flag still on, which the check constraint refuses.
  it("saves a table moved to General as unshared", async () => {
    mocks.table = table({ campaign_id: "c1", players_can_roll: true });
    const w = await mountView();
    await press(w, "Edit");
    w.findComponent({ name: "CampaignScopeField" }).vm.$emit("update:modelValue", null);
    await flushPromises();
    await press(w, "Save");
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ update: { campaign_id: null, players_can_roll: false } });
  });
});

describe("RollTableDetailView — library id", () => {
  it("renders the sheet, reads no own table, and moves to the copy on used", async () => {
    const wrapper = await mountView({ libraryId: "grimoire_forest_road" });
    expect(wrapper.get('[data-testid="sheet"]').text()).toBe("grimoire_forest_road");
    expect(mocks.idSeen).toBe("");
    wrapper.findComponent(SheetStub).vm.$emit("used", "11111111-1111-4111-8111-111111111111");
    expect(mocks.replace).toHaveBeenCalledWith("/roll-tables/11111111-1111-4111-8111-111111111111");
    wrapper.findComponent(SheetStub).vm.$emit("done");
    expect(mocks.push).toHaveBeenCalledWith("/roll-tables");
  });
});
