import { mount, RouterLinkStub } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import HearthWaitingCard from "./HearthWaitingCard.vue";
import type { WaitingRow } from "@/composables/player/useHearthWaiting";
import type { WaitingItem } from "@/lib/hearth/waitingItems";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";
import type { CampaignMessage, ItemDropMetadata, MessageMetadata } from "@/types/chat.types";

vi.mock("@/composables/currency/useCurrency", () => ({ useCurrency: () => ({ currency: ref(DND5E_CURRENCY) }) }));
vi.mock("@/composables/useLowArt", () => ({ useLowArt: () => ({ lowArt: ref(false) }) }));
vi.mock("@/composables/ai/useHideAiArt", () => ({ useHideAiArt: () => ({ shownArt: (url?: string | null) => url ?? null }) }));
vi.mock("@/components/chat/ChatItemDropDetails.vue", () => ({
  default: { props: ["itemId", "unidentified"], template: '<div data-testid="details" :data-unidentified="String(unidentified)">{{ itemId }}</div>' },
}));

const potion: ItemDropMetadata = {
  item_id: null,
  library_item_id: "srd_potion-of-healing",
  item_name: "Potion of Healing",
  item_rarity: null,
  description: "A red draught.",
  quantity: 3,
  quantity_remaining: 2,
  claims: [],
  claimed_by_user_id: null,
  claimed_by_name: null,
  claimed_party_member_id: null,
};

function row(kind: WaitingItem["kind"], metadata: unknown, extra: Partial<WaitingRow> = {}): WaitingRow {
  const message = { id: "m1", metadata: metadata as MessageMetadata } as CampaignMessage;
  return {
    key: "msg-m1",
    eyebrow: "Loot on the table",
    title: "Title",
    detail: null,
    action: "To the drop",
    messageId: "m1",
    drop: { messageId: "m1", kind, title: "Title", detail: null, message },
    to: null,
    ...extra,
  };
}

const render = (props: { row: WaitingRow; busy?: boolean; memberId?: string }) =>
  mount(HearthWaitingCard, { props, global: { stubs: { RouterLink: RouterLinkStub } } });
const labels = (w: ReturnType<typeof render>) => w.findAll("button").map((b) => b.text());
const press = (w: ReturnType<typeof render>, label: string) => w.findAll("button").find((b) => b.text() === label)!.trigger("click");

describe("HearthWaitingCard", () => {
  // Bug caught: the stack's original size shown as what is left.
  it("says how much of a stack is left and opens its details on request", async () => {
    const wrapper = render({ row: row("item", potion) });
    expect(wrapper.text()).toContain("2 of 3 left");
    expect(wrapper.text()).not.toContain("A red draught.");
    await press(wrapper, "Show details");
    expect(wrapper.text()).toContain("A red draught.");
    expect(wrapper.find('[data-testid="details"]').text()).toBe("srd_potion-of-healing");
  });

  // Bug caught: the stored rarity key shown to the player ("very_rare").
  it("says a rarity in words", () => {
    const text = render({ row: row("item", { ...potion, item_rarity: "very_rare", is_identified: true }) }).text();
    expect(text).toContain("Very Rare");
    expect(text).not.toContain("very_rare");
  });

  // Bug caught: no details on an unidentified drop, or details that tell what it is.
  it("opens an unidentified drop's details as unidentified", async () => {
    const wrapper = render({ row: row("item", { ...potion, is_identified: false }) });
    await press(wrapper, "Show details");
    expect(wrapper.find('[data-testid="details"]').attributes("data-unidentified")).toBe("true");
  });

  // Bug caught: a drop under Need or Greed taken outright, or no way to enter the roll from the Hearth.
  it("offers Need, Greed and Pass instead of Take while a roll is open", async () => {
    const roll = { seconds: 60, closes_at: new Date(Date.now() + 60_000).toISOString(), entries: [], resolved_at: null, outcome: null };
    const wrapper = render({ row: row("item", { ...potion, roll }), memberId: "pm1" });
    expect(labels(wrapper)).not.toContain("Take one");
    await press(wrapper, "Greed");
    expect(wrapper.emitted("choose")).toEqual([["greed"]]);
  });

  // Bug caught: coins already paid out offered to "Add to purse" again, or the total shown as my share.
  it("only says a split is in my purse, with my share and the total", async () => {
    const split = { share: { gp: 20 }, remainder: {}, members: [{ party_member_id: "pm1", name: "Bram" }], acks: [] };
    const wrapper = render({ row: row("split", { label: null, coins: { gp: 120 }, split, claimed_by_user_id: "dm" }) });
        expect(wrapper.text()).toContain("20 gp went into your purse");
    expect(wrapper.text()).toContain("your share of 120 gp");
    expect(labels(wrapper)).toEqual(["Got it"]);
    await press(wrapper, "Got it");
    expect(wrapper.emitted("ack")).toHaveLength(1);
  });

  // Bug caught: a chest claimed from the Hearth instead of opened where its atoms are.
  it("sends a chest to the chat and claims nothing", async () => {
    const wrapper = render({ row: row("chest", { loot_table_name: "Hoard" }) });
    expect(labels(wrapper)).toEqual(["Open chest"]);
    await press(wrapper, "Open chest");
    expect(wrapper.emitted("open-chat")).toHaveLength(1);
  });

  // Bug caught: a button that says less than the tap takes, or "one" of a single thing.
  it.each([
    ["Take all", { quantity: 3 }],
    ["Take one", { quantity: 3, claims: [] }],
    ["Take", { quantity: 1, claims: [] }],
  ])("says %s", (label, over) => {
    expect(labels(render({ row: row("item", { ...potion, claims: undefined, ...over }) }))[0]).toBe(label);
  });

  // Bug caught: a second tap while the claim is in flight.
  it.each([
    ["Take one", row("item", potion)],
    ["Add to purse", row("coins", { label: null, coins: { gp: 5 }, claimed_by_user_id: null })],
  ])("disables %s while the claim is in flight", (label, waiting) => {
    const button = render({ row: waiting, busy: true }).findAll("button")[0];
    expect(button.text()).toContain(label);
    expect(button.attributes("disabled")).toBeDefined();
  });
});

describe("HearthWaitingCard rarity", () => {
  // Bug caught: a free or Need or Greed card naming the rarity of an item nobody has identified.
  it("leaves the rarity off an item that will arrive unidentified, in its details too", async () => {
    const wrapper = render({ row: row("item", { ...potion, item_rarity: "very_rare" }) });
    expect(wrapper.text()).not.toContain("Very Rare");
    await press(wrapper, "Show details");
    expect(wrapper.find('[data-testid="details"]').attributes("data-unidentified")).toBe("true");
  });
});
