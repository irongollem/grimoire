import { formatCoins, type Coins, type CurrencyConfig } from "@/lib/currency/currency";
import { dropIsIdentified } from "@/lib/items/dropIdentified";
import { itemRarityLabel } from "@/types/item.types";
import type {
  CampaignMessage,
  CurrencyDropMetadata,
  ItemDropMetadata,
  LootChestMetadata,
  PlayerOfferMetadata,
  VendorOfferMetadata,
} from "@/types/chat.types";

export interface WaitingItem {
  messageId: string;
  /** "split": coins the DM already put in my purse, waiting only for my "Got it". */
  kind: "item" | "coins" | "split" | "chest" | "offer" | "vendor";
  title: string;
  /** Secondary line; null when there is nothing to add. */
  detail: string | null;
  /** The message itself, so a card renders without a lookup in the chat's message list. */
  message: CampaignMessage;
}

function priceText(coins: Coins, currency: CurrencyConfig): string | null {
  return formatCoins(coins, currency) || null;
}

function withQuantity(name: string, quantity: number): string {
  return quantity > 1 ? `${quantity}× ${name}` : name;
}

function describe(
  m: CampaignMessage,
  currency: CurrencyConfig,
  myMemberId: string | null,
): Omit<WaitingItem, "messageId" | "message"> | null {
  switch (m.type) {
    case "item_drop": {
      const d = m.metadata as ItemDropMetadata | null;
      if (!d) return null;
      const left = d.quantity_remaining ?? d.quantity;
      if (d.claimed_by_user_id !== null || left <= 0) return null;
      // Already in an open Need or Greed roll: the choice is made, there is nothing left for me to do.
      if (d.roll && d.roll.resolved_at === null && myMemberId && d.roll.entries.some((e) => e.party_member_id === myMemberId)) {
        return null;
      }
      return { kind: "item", title: withQuantity(d.item_name, left), detail: d.item_rarity && dropIsIdentified(d) ? itemRarityLabel(d.item_rarity) : null };
    }
    case "currency_drop": {
      const d = m.metadata as CurrencyDropMetadata | null;
      if (!d) return null;
      // A split the DM made is already paid out and stamped claimed; it waits only for my "Got it".
      if (d.split) {
        const { share, members, acks } = d.split;
        if (!myMemberId || !members.some((p) => p.party_member_id === myMemberId) || acks.includes(myMemberId)) return null;
        return { kind: "split", title: d.label ?? "Coins", detail: `${priceText(share, currency) ?? "Coins"} went into your purse` };
      }
      if (d.claimed_by_user_id !== null) return null;
      return { kind: "coins", title: d.label ?? "Coins", detail: priceText(d.coins, currency) };
    }
    case "loot_chest": {
      const d = m.metadata as LootChestMetadata | null;
      if (!d) return null;
      const left = d.claims_total - d.claims.length;
      if (left <= 0) return null;
      return { kind: "chest", title: d.loot_table_name, detail: `${left} of ${d.claims_total} left` };
    }
    case "player_offer": {
      const d = m.metadata as PlayerOfferMetadata | null;
      if (!d || d.sold_to_user_id !== null) return null;
      return { kind: "offer", title: withQuantity(d.item_name, d.quantity), detail: priceText(d.price, currency) };
    }
    case "vendor_offer": {
      const d = m.metadata as VendorOfferMetadata | null;
      if (!d || d.paid_by_user_id !== null) return null;
      return { kind: "vendor", title: d.item_name ?? d.description, detail: priceText(d.price, currency) };
    }
    default:
      return null;
  }
}

/**
 * Things on the table that are still up for grabs: loot, coins, chests and
 * offers posted at or after `sinceIso` by someone other than me, and not yet
 * claimed, bought or emptied. Newest first. A private whisper to someone else
 * is never shown. `myMemberId` is my seated character: a Need or Greed roll I
 * have already entered, and a coin split I have already acknowledged (or am not
 * part of), are not waiting. A split is honoured as the database wrote it: a
 * client-forged one is stripped by the insert trigger, so no sender check here.
 */
export function openTableItems(
  messages: readonly CampaignMessage[],
  myUserId: string | null | undefined,
  sinceIso: string,
  currency: CurrencyConfig,
  myMemberId: string | null,
): WaitingItem[] {
  const since = Date.parse(sinceIso);
  return messages
    .filter((m) => m.user_id !== myUserId)
    .filter((m) => m.recipient_user_id === null || m.recipient_user_id === myUserId)
    .filter((m) => Date.parse(m.created_at) >= since)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .flatMap((m) => {
      const d = describe(m, currency, myMemberId);
      return d ? [{ messageId: m.id, message: m, ...d }] : [];
    });
}
