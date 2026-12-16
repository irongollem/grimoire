import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import PartyPacks from "./PartyPacks.vue";

const mocks = vi.hoisted(() => ({ isDM: true, playingAs: false, drop: vi.fn(), remove: vi.fn(), chatFailure: vi.fn() }));
const rope = vi.hoisted(() => ({
  id: "r1", name: "Rope", quantity: 3, carried_by: null, quality: "standard", location: "backpack", is_container: false,
  is_identified: true, is_attuned: false, item_id: null, library_item_id: null, base_library_item_id: null, campaign_id: "c",
}));

vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: mocks.isDM }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c", canGenerate: false }) }));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => ({ playingAs: mocks.playingAs }) }));
vi.mock("@/stores/ui/party", () => ({
  usePartyUiStore: () => ({ packsSearch: "", packsAttuned: false, packsMagic: false, packsCursed: false, packsHasActiveFilters: false }),
}));
vi.mock("@/composables/items/usePartyInventory", () => ({
  usePartyInventory: () => ({ data: ref([rope]), isLoading: ref(false), isError: ref(false) }),
  useRemoveInventoryItem: () => ({ mutateAsync: mocks.remove }),
  useUpdateInventoryItem: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/composables/items/useGiveInventory", () => ({ useGiveInventoryItem: () => ({ mutate: vi.fn() }) }));
vi.mock("@/composables/items/useItemIndex", () => ({ useItemIndex: () => ({ data: ref([]) }) }));
vi.mock("@/composables/items/useStoredItemRefs", () => ({ useStoredItemRefs: () => ({ items: ref([]) }) }));
vi.mock("@/composables/rules/useSpecies", () => ({ useSpeciesByIds: () => ({ data: ref(new Map()) }) }));
vi.mock("@/composables/features/useSpeciesGrants", () => ({ useMembersSpeciesFeatures: () => ref(() => []) }));
vi.mock("@/composables/party/useMemberScores", () => ({ useMemberScores: () => ({ scoresOf: () => ({ str: 10 }) }) }));
vi.mock("@/composables/currency/useCurrency", () => ({ useCurrency: () => ({ formatCoins: () => "" }) }));
vi.mock("@/composables/useBreakpoint", () => ({ useBelow: () => ref(false), useIsTouch: () => ref(false) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: mocks.chatFailure }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendItemDrop: mocks.drop }) }));
vi.mock("./GiveCoinsDialog.vue", () => ({ default: { name: "GiveCoinsDialog", props: ["open"], template: "<div />" } }));
vi.mock("./PackColumn.vue", () => ({ default: { name: "PackColumn", props: ["column", "lootFor"], emits: ["drop"], template: "<div />" } }));

const mountPacks = () => mount(PartyPacks, { props: { party: [] } });
const coinsButton = (w: ReturnType<typeof mountPacks>) => w.findAll("button").find((b) => b.text() === "Give coins…");

beforeEach(() => {
  mocks.isDM = true;
  mocks.playingAs = false;
  mocks.drop.mockReset().mockResolvedValue(undefined);
  mocks.remove.mockReset().mockResolvedValue(undefined);
  mocks.chatFailure.mockReset();
});

describe("PartyPacks and the DM's loot (#1437 t7)", () => {
  it("opens Give coins from the header", async () => {
    const w = mountPacks();
    const dialog = w.findComponent({ name: "GiveCoinsDialog" });
    expect(dialog.props("open")).toBe(false);
    await coinsButton(w)!.trigger("click");
    expect(dialog.props("open")).toBe(true);
    expect(w.findComponent({ name: "PackColumn" }).props("lootFor")).toBeTypeOf("function");
  });

  // Fails if the gate drops either half: coins and "Give to…" would reach a player, or a DM playing one.
  it.each([
    ["a player", false, false],
    ["a DM playing a character", true, true],
  ])("offers neither coins nor loot to %s", (_who, isDM, playingAs) => {
    mocks.isDM = isDM;
    mocks.playingAs = playingAs;
    const w = mountPacks();
    expect(coinsButton(w)).toBeUndefined();
    expect(w.findComponent({ name: "GiveCoinsDialog" }).exists()).toBe(false);
    expect(w.findComponent({ name: "PackColumn" }).props("lootFor")).toBeUndefined();
  });

  // Fails if the row is removed before (or despite) a failed post: the item would be gone and never reach the table.
  it("keeps a player's row when the drop does not post, and removes it when it does", async () => {
    mocks.isDM = false;
    const w = mountPacks();
    mocks.drop.mockRejectedValueOnce(new Error("offline"));
    w.findComponent({ name: "PackColumn" }).vm.$emit("drop", rope);
    await flushPromises();
    expect(mocks.chatFailure).toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();

    w.findComponent({ name: "PackColumn" }).vm.$emit("drop", rope);
    await flushPromises();
    expect(mocks.remove).toHaveBeenCalledWith("r1");
  });
});
