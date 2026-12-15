import { DOMWrapper, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ItemSendMenu from "./ItemSendMenu.vue";
import type { Item } from "@/types/item.types";

const mocks = vi.hoisted(() => ({ drop: vi.fn() }));

// The real GiveToMenu and useGiveLoot run here: what reaches the chat post is what a player can read.
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendItemDrop: mocks.drop }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({ useIsRuleEnabled: () => ({ value: false }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ success: vi.fn() }) }));
vi.mock("@/composables/party/useActiveParty", async () => {
  const { ref } = await import("vue");
  return { useActiveParty: () => ({ data: ref([]) }) };
});
vi.mock("@/composables/items/useItemsByIds", async () => {
  const { ref } = await import("vue");
  return { useItemsByIds: () => ({ data: ref(new Map([["flame@sword", { id: "flame@sword", name: "Flame Tongue (Sword)", rarity: "rare", tags: [], mundane_image_url: null, mundane_description: null }]])) }) };
});
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => ({ openChat: vi.fn() }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));

const item = { id: "item-1", name: "Longsword", rarity: "mundane", tags: [] } as unknown as Item;

const doc = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
/** A magic item whose true art and description would spoil what it is. */
const flameTongue = {
  id: "item-2",
  name: "Sword",
  rarity: "rare",
  tags: [],
  image_url: "https://cdn/flame-tongue.webp",
  description: doc("A Flame Tongue: bursts into flame on command."),
  mundane_image_url: "https://cdn/plain-sword.webp",
  mundane_description: doc("A well-made longsword."),
} as unknown as Item;

const panel = () => new DOMWrapper(document.body.querySelector('[role="dialog"]')!);
const row = (label: string) => panel().findAll("button").find((b) => b.text().includes(label))!;

async function openMenu(forItem: Item = item) {
  const wrapper = mount(ItemSendMenu, { props: { item: forItem }, attachTo: document.body });
  await wrapper.get("button").trigger("click");
  await flushPromises();
  return wrapper;
}

/** Opens the menu, gives the item free to grab and returns the post's options. */
async function dropped(forItem: Item) {
  mocks.drop.mockClear();
  const wrapper = await openMenu(forItem);
  await row("Free to grab").trigger("click");
  await flushPromises();
  wrapper.unmount();
  return mocks.drop.mock.calls[0]![4] as { imageUrl: string | null; description: string | null; isContainer: boolean; quality: string };
}

beforeEach(() => { mocks.drop.mockReset().mockResolvedValue(undefined); });
afterEach(() => { document.body.innerHTML = ""; });

// Bug: an entry with bases was handed out bare (no base, which the database refuses) or before the base was chosen.
describe("an entry that comes on bases", () => {
  const entry = { id: "flame", name: "Flame Tongue", rarity: "rare", tags: [], bases: { items: [{ item: "sword" }] } } as unknown as Item;

  it("hands nothing out until a base is chosen, then the whole reference", async () => {
    await openMenu(entry);
    expect(row("Free to grab").element.hasAttribute("disabled")).toBe(true);
    await panel().get("[data-testid=base-option]").setValue(true);
    await row("Free to grab").trigger("click");
    await flushPromises();
    expect(mocks.drop).toHaveBeenCalledWith("Flame Tongue (Sword)", "flame@sword", 1, "rare", expect.anything());
  });
});

describe("ItemSendMenu quality (#1102)", () => {
  it("hands the item out at standard by default, and at the chosen quality when one is picked", async () => {
    expect((await dropped(item)).quality).toBe("standard");
    await openMenu();
    await panel().get('select[aria-label="Quality to hand out"]').setValue("masterwork");
    mocks.drop.mockClear();
    await row("Party stash").trigger("click");
    await flushPromises();
    expect(mocks.drop.mock.calls[0]?.[4]).toMatchObject({ quality: "masterwork", mode: "stash" });
  });
});

describe("ItemSendMenu hands out what the table may see", () => {
  it("shows a magic item with its mundane art and description only, so the chat never spoils it", async () => {
    const opts = await dropped(flameTongue);
    expect(opts.imageUrl).toBe("https://cdn/plain-sword.webp");
    expect(opts.description).toBe("A well-made longsword.");
    expect(JSON.stringify(mocks.drop.mock.calls[0])).not.toContain("Flame Tongue");
    expect(JSON.stringify(mocks.drop.mock.calls[0])).not.toContain("flame-tongue.webp");
  });

  it("shows a mundane item's own art and description", async () => {
    const opts = await dropped({ ...flameTongue, rarity: "mundane" } as unknown as Item);
    expect(opts.imageUrl).toBe("https://cdn/flame-tongue.webp");
    expect(opts.description).toBe("A Flame Tongue: bursts into flame on command.");
  });

  it("sends no description at all for an item that has none, and cuts a long one to 200 characters", async () => {
    expect((await dropped({ ...flameTongue, mundane_description: null } as unknown as Item)).description).toBeNull();
    const long = { ...flameTongue, mundane_description: doc("x".repeat(500)) } as unknown as Item;
    expect((await dropped(long)).description).toHaveLength(200);
  });

  it("marks a container item so the chat drop can be opened", async () => {
    expect((await dropped({ ...item, tags: ["container"] } as unknown as Item)).isContainer).toBe(true);
  });
});
