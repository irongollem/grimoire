import { useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { OPEN_LOOT_KEY } from "@/lib/campaignLiveSync/registry";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { useLootRollClock } from "@/composables/campaign/useLootRollClock";
import { useParty } from "@/composables/party/useParty";
import { useSpeaker } from "@/composables/party/useSpeaker";
import { useAuthStore } from "@/stores/auth";
import { useAppUiStore } from "@/stores/ui/app";
import type { CampaignMessage, CurrencyDropMetadata, ItemDropMetadata, LootRollChoice } from "@/types/chat.types";

/**
 * The one place a loot claim is made: the chat and the Hearth's cards both call these handlers.
 *
 * Each takes the message itself (the Hearth's rows are not in the chat's message list) and goes through the claim
 * functions of `useCampaignMessages`, so the chat singleton is patched too. After a claim the open-loot read and the
 * inventory, item and party queries are refreshed. A lost race is normal and silent for a claim; anything else on a
 * roll or an acknowledgement is reported through the chat's own failure toast.
 *
 * `enabled` gates the party read that names the claimer: the chat is mounted on every DM page and passes whether its
 * panel is open; the Hearth leaves it on. `memberId` is who receives the loot: the chat leaves it at the linked
 * character; the Hearth passes its seated one, which is the played character while a DM plays one.
 */
export function useLootClaims(options: { enabled?: () => boolean; memberId?: () => string | null } = {}) {
  const enabled = options.enabled ?? (() => true);
  const queryClient = useQueryClient();
  const auth = useAuthStore();
  const appUi = useAppUiStore();
  const { data: party } = useParty(enabled);
  const { speakerName } = useSpeaker(enabled);
  const { reportChatFailure } = useChatSendFailure();
  const { claimItemDrop, grabItemDrop, chooseLootRoll, resolveLootRoll, claimCurrencyDrop } = useCampaignMessages();
  const receiverId = () => (options.memberId ? options.memberId() : (auth.linkedPartyMemberId ?? null));

  function resolveClaimerName(): string {
    if (appUi.dmTalkAsNpcName) return appUi.dmTalkAsNpcName;
    const id = receiverId();
    if (id) {
      const character = (party.value ?? []).find((p) => p.id === id);
      if (character?.name) return speakerName(character);
    }
    return auth.publicName ?? "Someone";
  }

  function refreshOpenLoot() {
    void queryClient.invalidateQueries({ queryKey: [OPEN_LOOT_KEY] });
  }

  function refreshInventory() {
    void queryClient.invalidateQueries({ queryKey: ["party-inventory"] });
    void queryClient.invalidateQueries({ queryKey: ["items"] });
  }

  /** A roll that settled with winners moved items into inventories. */
  function refreshAfterRoll(meta: ItemDropMetadata) {
    refreshOpenLoot();
    if (meta.roll?.outcome === "won") refreshInventory();
  }

  /** Take: into my linked character's pack, or the stash. */
  async function claimItem(message: CampaignMessage, intoStash: boolean) {
    if (message.type !== "item_drop") return;
    if ((message.metadata as ItemDropMetadata).claimed_by_user_id) return;
    const partyMemberId = intoStash ? null : receiverId();
    // claim_item_drop stamps the claim AND inserts the party_inventory row in one transaction,
    // so a tab close or network drop cannot mark it claimed yet lose the item.
    try {
      await claimItemDrop(message.id, resolveClaimerName(), partyMemberId);
    } catch {
      return; // already claimed by someone else or RLS denied: nothing delivered
    }
    refreshInventory();
    refreshOpenLoot();
  }

  /** Grab `qty` of a stack. */
  async function grabItem(message: CampaignMessage, qty: number, intoStash: boolean) {
    if (message.type !== "item_drop") return;
    const partyMemberId = intoStash ? null : receiverId();
    // grab_item_drop records the grab AND delivers the quantity atomically.
    try {
      await grabItemDrop(message.id, qty, resolveClaimerName(), partyMemberId);
    } catch {
      return; // stack exhausted or RLS denied: nothing delivered
    }
    refreshInventory();
    refreshOpenLoot();
  }

  async function chooseRoll(messageId: string, choice: LootRollChoice) {
    const partyMemberId = receiverId();
    if (!partyMemberId) return;
    try {
      refreshAfterRoll(await chooseLootRoll(messageId, partyMemberId, choice));
    } catch (e) {
      reportChatFailure(e, "enter that roll, it may have closed");
    }
  }

  async function endRoll(messageId: string) {
    try {
      refreshAfterRoll(await resolveLootRoll(messageId));
    } catch (e) {
      reportChatFailure(e, "end the roll");
    }
  }

  async function claimCurrency(message: CampaignMessage) {
    if (message.type !== "currency_drop") return;
    if ((message.metadata as CurrencyDropMetadata).claimed_by_user_id) return;
    // claim_currency_drop credits the purse in the transaction that stamps the claim.
    try {
      await claimCurrencyDrop(message.id, resolveClaimerName(), receiverId());
    } catch {
      return; // lost the race or RLS denied: nothing credited
    }
    void queryClient.invalidateQueries({ queryKey: ["party"] });
    refreshOpenLoot();
  }

  /** "Got it" on a coin split: the purse is already paid, this only records that I saw it. */
  async function ackSplit(messageId: string) {
    const { error } = await supabase.rpc("ack_coin_split", { p_message_id: messageId });
    if (error) throw error;
    refreshOpenLoot();
  }

  /**
   * Resolve Need or Greed rolls at their deadline for these messages. Call once in setup, with the chat's
   * messages or the Hearth's open-loot rows; it is `useLootRollClock` with this file's resolve and refresh.
   */
  function watchRollClock(source: { readonly value: CampaignMessage[] }) {
    useLootRollClock(source, async (messageId) => {
      const meta = await resolveLootRoll(messageId);
      refreshAfterRoll(meta);
      return meta;
    });
  }

  return { resolveClaimerName, claimItem, grabItem, chooseRoll, endRoll, claimCurrency, ackSplit, watchRollClock };
}
