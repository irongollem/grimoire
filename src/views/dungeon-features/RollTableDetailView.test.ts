import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RollTableDetailView from "./RollTableDetailView.vue";
import type { RollTable, RollTableEntry } from "@/types/rollTable.types";

const mocks = vi.hoisted(() => ({
  table: null as RollTable | null,
  create: vi.fn(async (_row: unknown) => ({})),
  update: vi.fn(async (_row: unknown) => ({})),
  openTable: vi.fn(),
}));

vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenFamiliar: () => ({ value: true, __v_isRef: true }) }));
vi.mock("vue-router", () => ({
  useRoute: () => ({ params: {}, name: "roll-table" }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/composables/dungeon-features/useRollTables", () => ({
  useRollTable: () => ({ data: ref(mocks.table), isLoading: ref(false) }),
  useCreateRollTable: () => ({ mutateAsync: mocks.create }),
  useUpdateRollTable: () => ({ mutateAsync: mocks.update }),
  useDeleteRollTable: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/dungeon-features/useTableResolver", () => ({
  useTableResolver: () => ({
    tables: ref(mocks.table ? [mocks.table] : []),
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
vi.mock("@/stores/ui/ask", () => ({ useAskUiStore: () => ({ openTable: mocks.openTable }) }));

const ID = "11111111-1111-4111-8111-111111111111";

function entry(n: number, over: Partial<RollTableEntry> = {}): RollTableEntry {
  return { id: `e${n}`, min: n, max: n, label: `Entry ${n}`, encounter_id: null, notes: null, ...over };
}

function table(over: Partial<RollTable> = {}): RollTable {
  return {
    id: ID, user_id: "u", campaign_id: null, name: "Street scene", description: null,
    dice: "1d6", entries: [entry(1, { max: 3 }), entry(4)], tags: [], notes: null,
    ai_provenance: null, created_at: "", updated_at: "", ...over,
  };
}

async function mountView(props: { inlineNew?: boolean } = {}) {
  const { createPinia, setActivePinia } = await import("pinia");
  const pinia = createPinia();
  setActivePinia(pinia);
  const wrapper = mount(RollTableDetailView, {
    props: props.inlineNew ? { inlineNew: true } : { inlineId: ID },
    global: {
      plugins: [pinia],
      stubs: {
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
