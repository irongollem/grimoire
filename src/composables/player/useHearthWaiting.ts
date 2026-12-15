import { computed } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { usePlayerSessionState } from "@/composables/campaign/useCampaignSession";
import { useOpenLoot } from "@/composables/player/useOpenLoot";
import { useCurrency } from "@/composables/currency/useCurrency";
import { useSeatMember } from "@/composables/player/usePlayerNavPrefs";
import { usePlayerUnread } from "@/composables/player/usePlayerUnread";
import { openTableItems, type WaitingItem } from "@/lib/hearth/waitingItems";
import { isDeadHero } from "@/rules/heroHp";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";

export interface WaitingRow {
  key: string;
  eyebrow: string;
  title: string;
  detail: string | null;
  action: string;
  messageId: string;
  /** The loot row this card is for; null for a handout. The card renders and claims from it. */
  drop: WaitingItem | null;
  to: RouteLocationRaw | null;
}

const EYEBROW: Record<WaitingItem["kind"], string> = {
  item: "Loot on the table",
  coins: "Loot on the table",
  split: "Coins from the DM",
  chest: "Loot on the table",
  offer: "For sale",
  vendor: "For sale",
};

/**
 * What is waiting for this player, shared by the Hearth's section and the Hearth tab's badge, so the badge always
 * equals the number of cards: handouts, open loot rows and a called rest.
 * Loot is the running session's drops, coin splits awaiting a "Got it", chests and offers, read by `useOpenLoot`
 * (one narrow `campaign_messages` read, never the chat history). Between sessions it is not counted.
 * The session start is `usePlayerSessionState`, the query the player shell already holds, so the badge adds one
 * request per campaign (the loot read) and no second session read.
 * A rest the DM called is counted but is no row; the section shows it as a card. Table questions are not counted.
 */
export function useHearthWaiting() {
  const campaign = useCampaignStore();
  const { memberId, member } = useSeatMember();
  const { items: unread } = usePlayerUnread();
  const { currency } = useCurrency();
  const auth = useAuthStore();
  const { data: sessionState } = usePlayerSessionState(() => campaign.activeCampaignId);
  const startedAt = () => sessionState.value?.startedAt ?? null;
  const { messages, failed: lootFailed, retry: retryLoot } = useOpenLoot(startedAt);
  const seated = computed(() => !!campaign.activeCampaignId && !!memberId.value);

  const rows = computed<WaitingRow[]>(() => {
    if (!seated.value) return [];
    const handouts = unread.value
      .filter((i) => i.kind === "handout")
      .map((h): WaitingRow => ({
        key: `handout-${h.id}`,
        eyebrow: "Handout",
        title: h.title,
        detail: null,
        action: "Open",
        messageId: "",
        drop: null,
        to: h.to,
      }));
    const since = startedAt();
    const table = since
      ? openTableItems(messages.value, auth.user?.id ?? null, since, currency.value, memberId.value).map((t): WaitingRow => {
          const sender = t.kind === "offer" ? t.message.sender_name : null;
          return {
            key: `msg-${t.messageId}`,
            eyebrow: sender ? `For sale · from ${sender}` : EYEBROW[t.kind],
            title: t.title,
            detail: t.detail,
            action: t.kind === "offer" || t.kind === "vendor" ? "To the offer" : "To the drop",
            messageId: t.messageId,
            drop: t,
            to: null,
          };
        })
      : [];
    return [...handouts, ...table];
  });

  /** The rest the DM called and this character has not taken; a dead hero takes none. */
  const rest = computed(() => {
    const m = member.value;
    return seated.value && m && !isDeadHero(m) ? (m.rest_called ?? null) : null;
  });

  const count = computed(() => rows.value.length + (rest.value ? 1 : 0));

  // `messages` is every loot message of the session, open for me or not: a roll I have already entered
  // still needs its clock watched.
  return { rows, rest, count, messages, lootFailed, retryLoot };
}
