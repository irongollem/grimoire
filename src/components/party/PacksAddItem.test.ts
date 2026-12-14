import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";
import PacksAddItem from "./PacksAddItem.vue";

const mocks = vi.hoisted(() => ({ isDM: true, playingAs: false, drop: vi.fn(), chatFailure: vi.fn() }));

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: mocks.isDM }) }));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => ({ playingAs: mocks.playingAs }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c" }) }));
vi.mock("@/composables/items/usePartyInventory", () => ({ useAddInventoryItem: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }) }));
vi.mock("@/composables/items/useItemIndex", () => ({ useItemIndex: () => ({ data: ref([]) }) }));
vi.mock("@/composables/items/useBaseChoice", () => ({
  useBaseChoice: () => ({ entryId: ref(""), bases: ref([]), needsBase: ref(false), reference: computed(() => null), chosen: ref(null) }),
}));
vi.mock("@/composables/items/useHeldName", () => ({ useHeldName: () => ref(null) }));
vi.mock("@/composables/items/useItemsByIds", () => ({ useItemsByIds: () => ({ data: ref(new Map()) }) }));
vi.mock("@/composables/campaign/useCampaignBroadcast", () => ({ sendCampaignAnnouncement: vi.fn() }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendItemDrop: mocks.drop }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: mocks.chatFailure }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));
vi.mock("@/components/items/GiveToMenu.vue", () => ({
  default: { name: "GiveToMenu", props: ["item", "disabled"], emits: ["given"], template: "<div />" },
}));

const mountForm = () => mount(PacksAddItem, { props: { members: [] } });

beforeEach(() => {
  mocks.isDM = true;
  mocks.playingAs = false;
  mocks.drop.mockReset().mockResolvedValue(undefined);
  mocks.chatFailure.mockReset();
});

const dropButton = (w: ReturnType<typeof mountForm>) => w.findAll("button").find((b) => b.text() === "Drop in Chat");

describe("PacksAddItem loot (#1437 t7)", () => {
  // Fails if the conjured item carries a source (the server would eat a pack row) or ignores the typed quantity.
  it("gives the DM Give to… for a conjured item of the typed quantity, and closes once given", async () => {
    const w = mountForm();
    await w.get("input[aria-label='Quantity']").setValue("4");
    const menu = w.findComponent({ name: "GiveToMenu" });
    expect(dropButton(w)).toBeUndefined();
    expect(menu.props("item")).toMatchObject({ quantity: 4, itemRef: null });
    expect(menu.props("item")).not.toHaveProperty("source");
    expect(menu.props("disabled")).toBe(true);
    menu.vm.$emit("given");
    expect(w.emitted("close")).toHaveLength(1);
  });

  it.each([
    ["a player", false, false],
    ["a DM playing a character", true, true],
  ])("leaves Drop in Chat with %s", async (_who, isDM, playingAs) => {
    mocks.isDM = isDM;
    mocks.playingAs = playingAs;
    const w = mountForm();
    await flushPromises();
    expect(dropButton(w)).toBeDefined();
    expect(w.findComponent({ name: "GiveToMenu" }).exists()).toBe(false);
  });
});
