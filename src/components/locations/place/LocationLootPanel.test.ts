import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LocationLootPanel from "./LocationLootPanel.vue";
import { LOCATION_STATE_QUERY_KEY } from "@/composables/locations/useLocationState";
import type { LootPlacement } from "@/types/quest.types";
import type { LootTable } from "@/types/lootTable.types";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  dispatch: vi.fn(),
  remove: vi.fn(),
  invalidateQueries: vi.fn(),
}));

vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }) }));
vi.mock("@/composables/quests/useLootBatchChoice", () => ({ useLootBatchChoice: () => ({ answerFor: async () => ({ cancelled: false }) }) }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => ({ openChatAt: vi.fn() }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user: { id: "dm" } }) }));
vi.mock("@/composables/quests/useQuestFlow", () => ({
  useCreateLootPlacement: () => ({ mutateAsync: mocks.create }),
  useDeleteLootPlacement: () => ({ mutateAsync: mocks.remove }),
  useDispatchLoot: () => ({ mutateAsync: mocks.dispatch }),
}));
vi.mock("@/composables/items/useItemsByIds", () => ({ useItemsByIds: () => ({ data: { value: new Map() }, isLoading: { value: false } }) }));
vi.mock("@/composables/items/useItemIndex", () => ({ useItemIndex: () => ({ data: { value: [] } }) }));
vi.mock("@/composables/items/useStoredItemRefs", () => ({ useStoredItemRefs: () => ({ items: { value: [] }, find: () => undefined }) }));
vi.mock("@/composables/useImageUpload", () => ({ useImageUpload: () => ({ upload: vi.fn() }) }));

const lootTable = (overrides: Partial<LootTable> = {}): LootTable => ({
  id: "table-1", user_id: "dm", campaign_id: "campaign-1", name: "Vault cache",
  description: null, cr_tier: "any",
  entries: [{ id: "entry-1", type: "currency", drop_chance: 100, coins: { gp: 12 } }],
  tags: [], notes: null, monster_ids: [], created_at: "", updated_at: "",
  ...overrides,
});

const lootTablesRef = { value: [lootTable()] };
vi.mock("@/composables/dungeon-features/useLootTables", () => ({ useLootTables: () => ({ data: lootTablesRef }) }));

const loot = (overrides: Partial<LootPlacement> = {}): LootPlacement => ({
  id: "loot-1", beat_id: null, quest_id: null, location_id: "room-1", campaign_id: "campaign-1",
  kind: "currency", item_id: null, library_item_id: null, base_library_item_id: null, quantity: 1, label: "Chest by the door", payload: { coins: { gp: 12 } },
  source_type: "loot_table", source_id: "table-1", sort_order: 0, dispatch_message_id: null,
  dispatched_at: null, delivery_state: "held", quantity_remaining: 1, claimed_by_names: [],
  handed_out_this_session: false, created_by: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  ...overrides,
});

function mountPanel(props: Partial<InstanceType<typeof LocationLootPanel>["$props"]> = {}) {
  return mount(LocationLootPanel, {
    props: { locationId: "room-1", campaignId: "campaign-1", loot: [], ...props },
  });
}

function findButton(wrapper: ReturnType<typeof mountPanel>, label: string) {
  const button = wrapper.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === label);
  if (!button) throw new Error(`no AppButton labelled "${label}"`);
  return button;
}

/** The prepare form mounts on first open (#972), so most tests open it first. */
async function openForm(wrapper: ReturnType<typeof mountPanel>) {
  await findButton(wrapper, "Add loot").trigger("click");
}

describe("LocationLootPanel", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.create.mockReset();
    mocks.dispatch.mockReset();
    mocks.remove.mockReset();
    mocks.invalidateQueries.mockReset();
    lootTablesRef.value = [lootTable()];
  });

  // Bug: the Here tab's "Loot" drawer opened onto a second "Loot" heading.
  it("names itself, unless a drawer around it already does", () => {
    expect(mountPanel().findAll("h3").map((h) => h.text())).toEqual(["Loot"]);
    expect(mountPanel({ bare: true }).findAll("h3")).toHaveLength(0);
  });

  it("prepares a currency entry homed on the room, with no beat and no quest", async () => {
    mocks.create.mockResolvedValue({});
    const wrapper = mountPanel();
    await openForm(wrapper);
    await findButton(wrapper, "Currency").trigger("click");
    await wrapper.get('input[aria-label="Gold"]').setValue(12);
    await findButton(wrapper, "Prepare").trigger("click");

    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      beat_id: null,
      quest_id: null,
      location_id: "room-1",
      campaign_id: "campaign-1",
      kind: "currency",
      payload: { coins: { gp: 12 } },
      source_type: "prepared",
    }));
  });

  it("rolls a loot table into a held chest with claims_total and rolled_atoms", async () => {
    mocks.create.mockResolvedValue({});
    const wrapper = mountPanel();
    await openForm(wrapper);
    await findButton(wrapper, "Chest").trigger("click");

    const combobox = wrapper.findComponent({ name: "EntityCombobox" });
    await combobox.vm.$emit("update:modelValue", "table-1");
    await findButton(wrapper, "Roll").trigger("click");

    expect(wrapper.text()).toContain("12 gp");

    await findButton(wrapper, "Prepare").trigger("click");

    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      beat_id: null,
      quest_id: null,
      location_id: "room-1",
      campaign_id: "campaign-1",
      kind: "loot_chest",
      source_type: "loot_table",
      source_id: "table-1",
    }));
    const call = mocks.create.mock.calls[0]?.[0];
    expect(call.payload.claims_total).toBe(1);
    expect(call.payload.rolled_atoms).toHaveLength(1);
    expect(call.payload.loot_table_name).toBe("Vault cache");
  });

  it("disables Prepare for a loot chest until something has been rolled", async () => {
    const wrapper = mountPanel();
    await openForm(wrapper);
    await findButton(wrapper, "Chest").trigger("click");
    expect(findButton(wrapper, "Prepare").props("disabled")).toBe(true);
  });

  it("invalidates the room's location-state cache once loot is dropped", async () => {
    mocks.dispatch.mockResolvedValue([]);
    const wrapper = mountPanel({ loot: [loot()] });
    await findButton(wrapper, "Drop").trigger("click");
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: [LOCATION_STATE_QUERY_KEY] });
  });

  it("does not invalidate location state when the drop fails", async () => {
    mocks.dispatch.mockRejectedValue(new Error("nope"));
    const wrapper = mountPanel({ loot: [loot()] });
    await findButton(wrapper, "Drop").trigger("click");
    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
  });

  // #972: the form reads the loot tables, the item index and the stored item
  // refs, so a place that is only being looked at must not mount it.
  it("does not mount the prepare form until Add loot is pressed", async () => {
    const wrapper = mountPanel();
    expect(wrapper.find('[data-testid="location-loot-form"]').exists()).toBe(false);
    await openForm(wrapper);
    expect(wrapper.find('[data-testid="location-loot-form"]').exists()).toBe(true);
    // The form stays; the button that opened it goes.
    expect(wrapper.findAllComponents({ name: "AppButton" }).some((b) => b.props("label") === "Add loot")).toBe(false);
  });
});
