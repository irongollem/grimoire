import { computed, watch } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { useCampaignMessages, loadChatHistory } from "@/composables/campaign/useCampaignMessages";
import { useCurrency } from "@/composables/currency/useCurrency";
import { useSeatMember } from "@/composables/player/usePlayerNavPrefs";
import { usePlayerUnread } from "@/composables/player/usePlayerUnread";
import { openTableItems, type WaitingItem } from "@/lib/hearth/waitingItems";
import { isDeadHero } from "@/rules/heroHp";
import { useCampaignStore } from "@/stores/campaign";

export interface WaitingRow {
  key: string;
  eyebrow: string;
  title: string;
  detail: string | null;
  action: string;
  messageId: string;
  to: RouteLocationRaw | null;
}

const EYEBROW: Record<WaitingItem["kind"], string> = {
  item: "Loot on the table",
  coins: "Loot on the table",
  chest: "Loot on the table",
  offer: "For sale",
  vendor: "For sale",
};

/**
 * What is waiting for this player, shared by the Hearth's section and the Hearth tab's badge.
 * `startedAt` is the running session's start, null between sessions: table loot is only what was posted since then.
 * Only the Hearth passes it. Loot is read from the chat history, which the app defers until something shows it (#999),
 * and the badge is on every player page: there it counts handouts and a called rest, never loot.
 * A rest the DM called is counted but is no row; the section shows it as a card. Table questions are not counted.
 */
export function useHearthWaiting(startedAt: () => string | null = () => null) {
  const campaign = useCampaignStore();
  const { memberId, member } = useSeatMember();
  const { items: unread } = usePlayerUnread();
  const { messages, myUserId } = useCampaignMessages();
  const { currency } = useCurrency();
  const seated = computed(() => !!campaign.activeCampaignId && !!memberId.value);

  // The closed chat defers its history (#999), so ask for it only while there can be a loot row to read from it.
  watch(
    () => seated.value && !!startedAt(),
    (wanted) => {
      if (wanted) loadChatHistory();
    },
    { immediate: true },
  );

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
        to: h.to,
      }));
    const since = startedAt();
    const table = since
      ? openTableItems(messages.value, myUserId.value, since, currency.value).map((t): WaitingRow => {
          const sender = t.kind === "offer" ? (messages.value.find((m) => m.id === t.messageId)?.sender_name ?? null) : null;
          return {
            key: `msg-${t.messageId}`,
            eyebrow: sender ? `For sale · from ${sender}` : EYEBROW[t.kind],
            title: t.title,
            detail: t.detail,
            action: t.kind === "offer" || t.kind === "vendor" ? "To the offer" : "To the drop",
            messageId: t.messageId,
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

  return { rows, rest, count };
}
