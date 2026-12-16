import { describe, expect, it } from "vitest";
import type { CampaignMessage } from "@/types/chat.types";
import type { CurrencyConfig } from "@/lib/currency/currency";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";
import { openTableItems } from "./waitingItems";

function msg(o: Partial<CampaignMessage> & Pick<CampaignMessage, "id" | "type">): CampaignMessage {
  return {
    campaign_id: "c",
    user_id: "dm",
    recipient_user_id: null,
    sender_name: "DM",
    message: "",
    metadata: null,
    created_at: "2026-10-05T12:00:00Z",
    server_rolled: false,
    ...o,
  };
}
const SINCE = "2026-10-05T10:00:00Z";

describe("openTableItems", () => {
  it("lists open items, newest first, with readable titles", () => {
    const out = openTableItems(
      [
        msg({
          id: "item",
          type: "item_drop",
          created_at: "2026-10-05T11:00:00Z",
          metadata: { item_id: null, item_name: "Potion of Healing", item_rarity: "common", quantity: 3, quantity_remaining: 2, claimed_by_user_id: null, claimed_by_name: null, claimed_party_member_id: null },
        }),
        msg({
          id: "chest",
          type: "loot_chest",
          created_at: "2026-10-05T13:00:00Z",
          metadata: { loot_table_id: null, loot_table_name: "Goblin Hoard", chest_image_url: null, rolled_atoms: [], claims: [{ atom_id: "a", claimed_by_user_id: "u", claimed_by_name: "n", claimed_at: "" }, { atom_id: "b", claimed_by_user_id: "u", claimed_by_name: "n", claimed_at: "" }], claims_total: 4 },
        }),
        msg({
          id: "coins",
          type: "currency_drop",
          created_at: "2026-10-05T12:30:00Z",
          metadata: { label: null, coins: { gp: 5, sp: 3 }, claimed_by_user_id: null, claimed_by_name: null, claimed_party_member_id: null },
        }),
      ],
      "me",
      SINCE,
      DND5E_CURRENCY,
      "m1",
    );
    expect(out.map((i) => i.messageId)).toEqual(["chest", "coins", "item"]);
    expect(out[0]).toMatchObject({ kind: "chest", title: "Goblin Hoard", detail: "2 of 4 left" });
    expect(out[1]).toMatchObject({ kind: "coins", title: "Coins", detail: "5 gp 3 sp" });
    expect(out[2]).toMatchObject({ kind: "item", title: "2× Potion of Healing" });
  });

  it("keeps what was whispered to me and what was posted at the very moment the session opened", () => {
    const vendor = { description: "Rations", item_name: "Hard tack", item_id: null, price: { sp: 5 }, paid_by_user_id: null, paid_by_name: null, paid_party_member_id: null };
    const out = openTableItems(
      [
        msg({ id: "whisper", type: "vendor_offer", recipient_user_id: "me", metadata: vendor }),
        msg({ id: "atStart", type: "vendor_offer", created_at: SINCE, metadata: vendor }),
      ],
      "me",
      SINCE,
      DND5E_CURRENCY,
      "m1",
    );
    expect(out.map((i) => i.messageId).sort()).toEqual(["atStart", "whisper"]);
    // A vendor offer is titled by the item when it has one, not the description.
    expect(out[0].title).toBe("Hard tack");
  });

  it("titles a single item plainly, drops a drop with none left, and names a labelled coin drop", () => {
    const item = { item_id: null, item_name: "Potion", item_rarity: null, quantity: 1, claimed_by_user_id: null, claimed_by_name: null, claimed_party_member_id: null };
    const out = openTableItems(
      [
        msg({ id: "one", type: "item_drop", metadata: item }),
        msg({ id: "none", type: "item_drop", metadata: { ...item, quantity_remaining: 0 } }),
        msg({ id: "hoard", type: "currency_drop", metadata: { label: "Dragon hoard", coins: {}, claimed_by_user_id: null, claimed_by_name: null, claimed_party_member_id: null } }),
      ],
      "me",
      SINCE,
      DND5E_CURRENCY,
      "m1",
    );
    expect(out.map((i) => i.messageId).sort()).toEqual(["hoard", "one"]);
    expect(out.find((i) => i.messageId === "one")?.title).toBe("Potion");
    // Zero coins print nothing rather than an empty string.
    expect(out.find((i) => i.messageId === "hoard")).toMatchObject({ title: "Dragon hoard", detail: null });
  });

  it("drops claimed, emptied, sold, paid, mine, old and whispered-to-others", () => {
    const claimedItem = { item_id: null, item_name: "X", item_rarity: null, quantity: 1, claimed_by_user_id: "u", claimed_by_name: "n", claimed_party_member_id: null };
    const offer = { item_name: "Sword", item_id: null, inventory_item_id: "i", quantity: 1, price: { gp: 10 }, seller_party_member_id: "s", sold_to_user_id: null, sold_to_name: null, sold_to_party_member_id: null };
    const vendor = { description: "Rations", item_name: null, item_id: null, price: { sp: 5 }, paid_by_user_id: null, paid_by_name: null, paid_party_member_id: null };
    const out = openTableItems(
      [
        msg({ id: "claimed", type: "item_drop", metadata: claimedItem }),
        msg({ id: "empty", type: "loot_chest", metadata: { loot_table_id: null, loot_table_name: "E", chest_image_url: null, rolled_atoms: [], claims: [{ atom_id: "a", claimed_by_user_id: "u", claimed_by_name: "n", claimed_at: "" }], claims_total: 1 } }),
        msg({ id: "sold", type: "player_offer", metadata: { ...offer, sold_to_user_id: "u" } }),
        msg({ id: "paid", type: "vendor_offer", metadata: { ...vendor, paid_by_user_id: "u" } }),
        msg({ id: "mine", type: "player_offer", user_id: "me", metadata: offer }),
        msg({ id: "old", type: "vendor_offer", created_at: "2026-10-01T00:00:00Z", metadata: vendor }),
        msg({ id: "whisper", type: "vendor_offer", recipient_user_id: "someone", metadata: vendor }),
        msg({ id: "chat", type: "chat" }),
        msg({ id: "okOffer", type: "player_offer", user_id: "other", metadata: { ...offer, quantity: 2 } }),
        msg({ id: "okVendor", type: "vendor_offer", metadata: vendor }),
      ],
      "me",
      SINCE,
      DND5E_CURRENCY,
      "m1",
    );
    expect(out.map((i) => i.messageId).sort()).toEqual(["okOffer", "okVendor"]);
    expect(out.find((i) => i.messageId === "okOffer")).toMatchObject({ kind: "offer", title: "2× Sword", detail: "10 gp" });
    expect(out.find((i) => i.messageId === "okVendor")).toMatchObject({ kind: "vendor", title: "Rations", detail: "5 sp" });
  });

  it("prices in the campaign's own coins, not the 5e ones", () => {
    const dollars: CurrencyConfig = {
      denominations: [
        { key: "dollar", name: "Dollar", abbr: "$", value: 100, color: "#00aa00", makes_change: true },
        { key: "cent", name: "Cent", abbr: "c", value: 1, color: "#888888", makes_change: true },
      ],
      default_key: "dollar",
    };
    const out = openTableItems(
      [msg({ id: "v", type: "vendor_offer", metadata: { description: "Pie", item_name: null, item_id: null, price: { dollar: 2, cent: 50 }, paid_by_user_id: null, paid_by_name: null, paid_party_member_id: null } })],
      "me",
      SINCE,
      dollars,
      "m1",
    );
    expect(out[0].detail).toBe("2 $ 50 c");
  });

  const drop = { item_id: null, item_name: "Ring", item_rarity: null, quantity: 1, claimed_by_user_id: null, claimed_by_name: null, claimed_party_member_id: null };
  const entry = (party_member_id: string) => ({ party_member_id, user_id: "u", name: "n", choice: "need" as const, roll: 4, at: SINCE });
  const roll = (entries: ReturnType<typeof entry>[], resolved_at: string | null) => ({ seconds: 60, closes_at: SINCE, entries, resolved_at, outcome: null });

  // Bug: a drop I have already rolled Need on stays in "Waiting for you" (and in the badge) until the roll closes.
  it.each([
    ["my entry in an open roll", roll([entry("m1")], null), "m1", []],
    ["someone else's entry", roll([entry("m2")], null), "m1", ["d"]],
    ["my entry in a settled roll with a copy left", roll([entry("m1")], SINCE), "m1", ["d"]],
  ])("handles %s", (_name, r, me, expected) => {
    const out = openTableItems([msg({ id: "d", type: "item_drop", metadata: { ...drop, roll: r } })], "me", SINCE, DND5E_CURRENCY, me);
    expect(out.map((i) => i.messageId)).toEqual(expected);
  });

  const split = (acks: string[]) => ({
    label: null,
    coins: { gp: 40 },
    claimed_by_user_id: "dm",
    claimed_by_name: "DM",
    claimed_party_member_id: null,
    split: { share: { gp: 20 }, remainder: {}, members: [{ party_member_id: "m1", name: "A" }, { party_member_id: "m2", name: "B" }], acks },
  });

  // Bug: a split (stamped claimed) never shown; one already acknowledged nagging again; a bystander told coins went into their purse.
  it.each([
    ["unacknowledged", split(["m2"]), "m1", 1],
    ["acknowledged by me", split(["m1"]), "m1", 0],
    ["not a recipient", split([]), "m3", 0],
    ["no character", split([]), null, 0],
  ])("counts a coin split: %s", (_name, metadata, me, count) => {
    const out = openTableItems([msg({ id: "s", type: "currency_drop", metadata })], "me", SINCE, DND5E_CURRENCY, me);
    expect(out).toHaveLength(count);
  });

  // Bug: the split card printing the whole pot instead of my share, or losing the message its "Got it" needs.
  it("words a split by my share and carries its message", () => {
    const m = msg({ id: "s", type: "currency_drop", metadata: split([]) });
    const [item] = openTableItems([m], "me", SINCE, DND5E_CURRENCY, "m1");
    expect(item).toMatchObject({ kind: "split", detail: "20 gp went into your purse" });
    expect(item.message).toBe(m);
  });

  // Bug: a split-shaped whisper to another player, naming my character, counted for me.
  it("never counts a split whispered to someone else", () => {
    const m = msg({ id: "w", type: "currency_drop", user_id: "p2", recipient_user_id: "p3", metadata: split([]) });
    expect(openTableItems([m], "me", SINCE, DND5E_CURRENCY, "m1")).toEqual([]);
  });
});

describe("openTableItems rarity", () => {
  // Bug caught: the waiting row naming the rarity of an item nobody has identified.
  it("gives the rarity only for a drop that will arrive identified", () => {
    const drop = { item_id: null, item_name: "Ring", item_rarity: "rare", quantity: 1, claimed_by_user_id: null, claimed_by_name: null, claimed_party_member_id: null };
    const detail = (extra: Record<string, unknown>) =>
      openTableItems([msg({ id: "d", type: "item_drop", created_at: "2026-10-05T11:00:00Z", metadata: { ...drop, ...extra } })], "me", SINCE, DND5E_CURRENCY, "m1")[0].detail;
    expect(detail({})).toBeNull();
    expect(detail({ is_identified: false })).toBeNull();
    expect(detail({ is_identified: true })).toBe("Rare");
  });
});
