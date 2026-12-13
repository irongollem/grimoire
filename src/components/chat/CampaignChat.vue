<template>
  <!-- ── Desktop and tablet: the body of the right-hand dock (SideDock), kept alive while the Familiar has the dock ── -->
  <Teleport v-if="docked" to="#side-dock-body" defer>
    <div v-show="appUi.chatOpen" class="flex min-h-0 flex-1 flex-col">
      <ChatPanelContent
        v-if="chatOpened"
        docked
        :messages="messages"
        :loading="loading"
        :loading-older="loadingOlder"
        :has-older="hasOlder"
        :my-user-id="myUserId ?? ''"
        :members="members"
        :party="party"
        :npcs="npcs"
        :focus-message-id="appUi.chatFocusMessageId"
        :focus-request="appUi.chatFocusRequest"
        :send-text="handleSend"
        @send-roll="handleRoll"
        @delete="handleDelete"
        @delete-all="handleDeleteAll"
        @claim="handleClaim"
        @grab="handleGrab"
        @loot-roll-choose="handleLootRollChoose"
        @loot-roll-end="handleLootRollEnd"
        @claim-currency="handleClaimCurrency"
        @claim-to-npc="handleClaimToNpc"
        @claim-loot-chest="handleClaimLootChest"
        @pay-vendor-offer="handlePayVendorOffer"
        @send-vendor-offer="handleSendVendorOffer"
        @buy-player-offer="handleBuyPlayerOffer"
        @load-older="loadOlder"
        @close="appUi.chatOpen = false"
      />
    </div>
  </Teleport>

  <!-- ── Right-edge tab (always visible when panel is closed, unless hideTab) ── -->
  <Transition name="tab-fade">
    <button
      v-if="!appUi.chatOpen && !hideTab"
      type="button"
      class="chat-no-print fixed right-[env(safe-area-inset-right)] z-40 flex flex-col items-center gap-1.5 px-2 py-3 rounded-l-xl border border-r-0 border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors shadow-lg select-none"
      :class="dockOpen ? 'md:hidden' : ''"
      :style="{ top: tabTop + 'px', touchAction: 'none' }"
      title="Open chat"
      @pointerdown="onTabPointerDown"
    >
      <div class="relative">
        <IconMessage class="h-4 w-4" />
        <span v-if="appUi.chatHasUnread" class="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-destructive" />
      </div>
    </button>
  </Transition>

  <!-- ── Mobile: overlay backdrop + slide-up panel ── -->
  <Transition name="fade">
    <div
      v-if="appUi.chatOpen"
      class="chat-no-print fixed inset-0 z-40 bg-black/40 md:hidden"
      @click="appUi.chatOpen = false"
    />
  </Transition>
  <Transition name="slide-up">
    <div
      v-if="appUi.chatOpen"
      class="chat-no-print fixed bottom-[calc(4rem+env(safe-area-inset-bottom)+var(--dock-bottom,0px))] inset-x-0 z-50 flex flex-col bg-card border-t border-border rounded-t-2xl md:hidden"
      :style="[{ height: '65vh' }, keyboard.sheetStyle.value]"
    >
      <ChatPanelContent
        :messages="messages"
        :loading="loading"
        :loading-older="loadingOlder"
        :has-older="hasOlder"
        :my-user-id="myUserId ?? ''"
        :members="members"
        :party="party"
        :npcs="npcs"
        :focus-message-id="appUi.chatFocusMessageId"
        :focus-request="appUi.chatFocusRequest"
        :send-text="handleSend"
        @send-roll="handleRoll"
        @delete="handleDelete"
        @delete-all="handleDeleteAll"
        @claim="handleClaim"
        @grab="handleGrab"
        @loot-roll-choose="handleLootRollChoose"
        @loot-roll-end="handleLootRollEnd"
        @claim-currency="handleClaimCurrency"
        @claim-to-npc="handleClaimToNpc"
        @claim-loot-chest="handleClaimLootChest"
        @pay-vendor-offer="handlePayVendorOffer"
        @send-vendor-offer="handleSendVendorOffer"
        @buy-player-offer="handleBuyPlayerOffer"
        @load-older="loadOlder"
        @close="appUi.chatOpen = false"
      />
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { safeLocalStorage } from "@/lib/safeLocalStorage";
import { ref, watch, computed, onMounted, onUnmounted, defineAsyncComponent } from "vue";
import { IconMessage } from '@/lib/icons';
import { loadReadMarker, resolveChatUnread, saveReadMarker, type ReadMarker } from "@/components/chat/chatUnread";
import { useCampaignStore } from "@/stores/campaign";
import { useAppUiStore } from "@/stores/ui/app";
import { useAbove } from "@/composables/useBreakpoint";
import { useKeyboardSheet } from "@/composables/useKeyboardSheet";
import { useSideDockOpen } from "@/composables/layout/useSideDockOpen";
import { useCampaignMessages, loadChatHistory } from "@/composables/campaign/useCampaignMessages";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { useAuthStore } from "@/stores/auth";
import { useToast } from "@/composables/useToast";
import { postgrestMessage, useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { useQueryClient } from "@tanstack/vue-query";
import { useAddInventoryItem } from "@/composables/items/usePartyInventory";
import { resolveItemById, useItemsByIds } from "@/composables/items/useItemsByIds";
import { useSpeaker } from "@/composables/party/useSpeaker";
import { useParty } from "@/composables/party/useParty";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { getNpcDisplayName } from "@/lib/npcDisplay";
import { getNpcPlayerFace } from "@/lib/npcPlayerFace";
import { useLootRollClock } from "@/composables/campaign/useLootRollClock";
import type { RollResult } from "@/lib/dice/dice";
import { mightBeAnswered, type StoredMention } from "@/lib/chat/chatMentions";
import { sendChatLine } from "./chatSend";
import { useAiUseGate } from "@/composables/ai/useAiUseGate";
import type { ItemDropMetadata, LootRollChoice, CurrencyDropMetadata, VendorOfferMetadata, PlayerOfferMetadata, LootChestMetadata } from "@/types/chat.types";
import { canAfford, hasCoins, type Coins } from "@/lib/currency/currency";
import { knownCoins } from "@/lib/dungeon-features/lootTableRoll";
import { useAdjustPurse } from "@/composables/items/usePurseWrites";
import { useCurrency } from "@/composables/currency/useCurrency";
import { itemRefColumns } from "@/lib/itemRef";
import { offerItemRef } from "@/lib/chat/offerItemRef";
import type { Item } from "@/types/item.types";

// Every page carries the chat's tab; its messages and their cards load when it is first opened.
const ChatPanelContent = defineAsyncComponent(() => import("./ChatPanelContent.vue"));

const { hideTab = false } = defineProps<{ hideTab?: boolean }>();

// ── Chat tab vertical drag ──────────────────────────────────────────────────
const CHAT_TAB_TOP_KEY = "grimoire:chat-tab-top";

function clampTabTop(v: number): number {
  return Math.max(8, Math.min(v, window.innerHeight - 100));
}

function getInitialTop(): number {
  const stored = safeLocalStorage().getItem(CHAT_TAB_TOP_KEY);
  if (stored) {
    const v = parseFloat(stored);
    if (!isNaN(v)) return clampTabTop(v);
  }
  return Math.round(window.innerHeight * 0.7);
}

const tabTop = ref(0);
const dragState = ref<{ startY: number; startTop: number } | null>(null);

onMounted(() => {
  tabTop.value = getInitialTop();
});

function onTabPointerDown(e: PointerEvent) {
  e.preventDefault();
  dragState.value = { startY: e.clientY, startTop: tabTop.value };
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
}

function onPointerMove(e: PointerEvent) {
  if (!dragState.value) return;
  const delta = e.clientY - dragState.value.startY;
  tabTop.value = clampTabTop(dragState.value.startTop + delta);
}

function onPointerUp(e: PointerEvent) {
  if (!dragState.value) return;
  const delta = Math.abs(e.clientY - dragState.value.startY);
  const wasTap = delta < 6;
  safeLocalStorage().setItem(CHAT_TAB_TOP_KEY, String(tabTop.value));
  dragState.value = null;
  window.removeEventListener("pointermove", onPointerMove);
  window.removeEventListener("pointerup", onPointerUp);
  if (wasTap) {
    // Touch browsers fire a synthetic `click` event after pointerup. Because
    // the tab is draggable, the tab button itself doesn't handle the click —
    // the click fires at the touch-release coordinates, which is exactly
    // where the newly-rendered mobile backdrop lives (same Y as the tab). The
    // backdrop's @click would immediately close the chat we just opened, so
    // we swallow the next click once.
    window.addEventListener(
      "click",
      (ce) => { ce.stopImmediatePropagation(); ce.preventDefault(); },
      { once: true, capture: true },
    );
    appUi.toggleChat();
  }
}

onUnmounted(() => {
  window.removeEventListener("pointermove", onPointerMove);
  window.removeEventListener("pointerup", onPointerUp);
});

const appUi = useAppUiStore();
// Kept once opened, so the dock's other tabs hide the chat rather than rebuild it.
const chatOpened = ref(false);
watch(
  () => appUi.chatOpen,
  (open) => {
    if (open) chatOpened.value = true;
  },
  { immediate: true },
);
const isDesktop = useAbove("md");
// On a phone the sheet reaches from the status bar to the keyboard while one is up, over the bottom bar.
const keyboard = useKeyboardSheet();
// The tab sits on the right edge; with the dock open on another tab (md and up) it is not needed.
const dockOpen = useSideDockOpen();
// The dock is there from `md`; the chat sits in it while open, and stays mounted behind the other tabs so a draft survives a tab switch.
const docked = computed(() => isDesktop.value && dockOpen.value);
const auth = useAuthStore();
const campaign = useCampaignStore();
const { ensureAiNotice } = useAiUseGate();
const { messages, unreadMessages, loading, loadingOlder, hasOlder, loadOlder, ensureMessage, sendMessage, askCharacterReply, sendRoll, claimItemDrop, grabItemDrop, chooseLootRoll, resolveLootRoll, claimCurrencyDrop, claimLootChestAtom, sendVendorOffer, claimVendorOffer, claimPlayerOffer, deleteMessage, deleteAllMessages, myUserId } =
  useCampaignMessages();
const toast = useToast();
const { reportChatFailure, reportMessageFailure } = useChatSendFailure();
// The chat widget is mounted on every DM page so it can raise the unread badge,
// but members / party / item catalogue / NPCs are only ever read by the panel's
// own UI and its claim handlers. Gate them on the panel actually being open —
// otherwise every page load pulled the full item catalogue (plus the SRD item
// table) and every NPC row for a panel the user never opened.
const chatOpen = () => appUi.chatOpen;
const { data: members } = useCampaignMembers(chatOpen);
const { data: party }    = useParty(chatOpen);
const { speakerName } = useSpeaker(chatOpen);
// Both lookups below resolve an item a chat message already names, so they read exactly
// those items by id, with no source or edition filter (#961), and only while the panel is open.
const namedItemIds = computed(() =>
  messages.value.flatMap((m) => {
    if (m.type === "vendor_offer") return [offerItemRef(m.metadata as VendorOfferMetadata)];
    if (m.type === "loot_chest") return ((m.metadata as LootChestMetadata).rolled_atoms ?? []).map((a) => a.item_id ?? null);
    return [];
  }),
);
const { data: namedItems } = useItemsByIds(namedItemIds, () => ({ enabled: appUi.chatOpen }));
const { data: npcsData } = useNpcs(chatOpen);
const { mutateAsync: addInventoryItem }    = useAddInventoryItem();
const { currency } = useCurrency();
const { mutateAsync: adjustPurse }         = useAdjustPurse();
const queryClient = useQueryClient();

// The DM's "As:" persona list. `getNpcDisplayName`, not `n.name`: an NPC with
// an unrevealed alter ego speaks under its cover, and the raw name posted the
// true one as `sender_name` on every line the DM said in that persona — the
// loudest possible place for it, above the message, in everyone's chat.
//
// The picker keeps the DM's label (`name`), but the line's `sender_name` and
// face are `speakerName` / `face`: what the player projection would show
// (`getNpcPlayerFace`), so a name or portrait the DM has not shared never
// reaches the shared chat (#1270 review).
const npcs = computed(() =>
  (npcsData.value ?? []).map((n) => {
    // What a line said as this NPC shows players (#1270): the name and face the player projection would hand out, so a
    // hidden portrait or an unrevealed name never reaches the shared chat.
    const seen = getNpcPlayerFace(n);
    return {
      id: n.id,
      name: getNpcDisplayName(n) ?? "???",
      speakerName: seen.name ?? "???",
      face: { portrait: seen.portrait, focal: seen.focal },
    };
  })
);

// The persona name is stored as a snapshot when the DM picks it, so revealing
// (or re-concealing) that NPC mid-session would leave the old identity on every
// subsequent line. Re-sync it whenever the list changes; setDmTalkAsNpc no-ops
// when nothing moved.
watch(npcs, (list) => {
  if (!appUi.dmTalkAsNpcId) return;
  const npc = list.find((n) => n.id === appUi.dmTalkAsNpcId);
  // Only when the NPC is actually in the list. A miss means the query is
  // between fetches (or the NPC was deleted), and blanking the name there would
  // silently drop the DM's chosen persona back to their own name mid-sentence.
  if (npc) appUi.setDmTalkAsNpc(npc.id, npc.speakerName, npc.face);
});

// The dot is a read position, not a transition (chatUnread.ts). `messages` is
// mutated in place (push + sort), so watch what the position depends on: the
// newest message, how many there are (a refetch can add older ones without
// changing the newest), whether the chat is on screen, and the campaign.
const chatViewing = computed(() => appUi.chatOpen);
let markerKey: string | null = null;
let marker: ReadMarker | null = null;

function syncChatUnread() {
  const userId = auth.user?.id;
  const campaignId = campaign.activeCampaignId;
  if (!userId || !campaignId) {
    appUi.chatHasUnread = false;
    return;
  }
  const key = `${userId}:${campaignId}`;
  if (key !== markerKey) {
    markerKey = key;
    marker = loadReadMarker(userId, campaignId);
  }
  const result = resolveChatUnread({
    // Right after a campaign switch the list can still hold the old campaign's
    // messages for a tick; reading them against the new campaign's marker would
    // adopt the wrong newest message.
    messages: unreadMessages.value.filter((m) => m.campaign_id === campaignId),
    marker,
    viewing: chatViewing.value,
    myUserId: userId,
  });
  appUi.chatHasUnread = result.unread;
  if (result.marker && result.marker !== marker) {
    marker = result.marker;
    saveReadMarker(userId, campaignId, result.marker);
  }
}

watch(
  () => [unreadMessages.value.at(-1)?.id, unreadMessages.value.length, chatViewing.value, campaign.activeCampaignId, auth.user?.id],
  syncChatUnread,
  { immediate: true },
);

// The history is read when the chat first opens, not at boot (#999): until then
// the dot runs off a narrow probe of the newest rows (`unreadMessages`).
watch(chatViewing, (open) => { if (open) loadChatHistory(); }, { immediate: true });

watch(() => appUi.chatFocusRequest, () => {
  if (appUi.chatFocusMessageId) void ensureMessage(appUi.chatFocusMessageId).catch(() => { /* chat keeps its current window */ });
});

function resolveClaimerName(): string {
  if (appUi.dmTalkAsNpcName) return appUi.dmTalkAsNpcName;
  if (auth.linkedPartyMemberId) {
    const character = (party.value ?? []).find(p => p.id === auth.linkedPartyMemberId);
    if (character?.name) return speakerName(character);
  }
  return auth.publicName ?? 'Someone';
}

async function handleClaim({ messageId, intoStash }: { messageId: string; intoStash: boolean }) {
  const msg = messages.value.find(m => m.id === messageId);
  if (!msg || msg.type !== 'item_drop') return;
  const meta = msg.metadata as ItemDropMetadata;
  if (meta.claimed_by_user_id) return;

  const partyMemberId = intoStash ? null : (auth.linkedPartyMemberId ?? null);
  const claimerName = resolveClaimerName();

  // claim_item_drop now stamps the claim AND inserts the party_inventory row in
  // one transaction (identification/container flags derived from the drop meta),
  // so a tab close / network drop can no longer mark it claimed yet lose the item.
  try {
    await claimItemDrop(messageId, claimerName, partyMemberId);
  } catch {
    return; // already claimed by someone else or RLS denied — nothing delivered
  }
  void queryClient.invalidateQueries({ queryKey: ["party-inventory"] });
  void queryClient.invalidateQueries({ queryKey: ["items"] });
}

async function handleGrab({ messageId, qty, intoStash }: { messageId: string; qty: number; intoStash: boolean }) {
  const msg = messages.value.find(m => m.id === messageId);
  if (!msg || msg.type !== 'item_drop') return;

  const partyMemberId = intoStash ? null : (auth.linkedPartyMemberId ?? null);
  const claimerName = resolveClaimerName();

  // grab_item_drop now records the grab AND delivers the quantity — auto-stacking
  // onto an existing carried backpack/belt row, or inserting a new one — atomically,
  // so a tab close can't record the grab yet lose the item.
  try {
    await grabItemDrop(messageId, qty, claimerName, partyMemberId);
  } catch {
    return; // stack exhausted or RLS denied — nothing delivered
  }
  void queryClient.invalidateQueries({ queryKey: ["party-inventory"] });
  void queryClient.invalidateQueries({ queryKey: ["items"] });
}

// Every open client nudges the server at a roll's deadline; the RPC is idempotent.
useLootRollClock(messages, async (messageId) => {
  const meta = await resolveLootRoll(messageId);
  refreshAfterRoll(meta);
  return meta;
});

/** A roll that settled with winners moved items into inventories. */
function refreshAfterRoll(meta: ItemDropMetadata) {
  if (meta.roll?.outcome !== 'won') return;
  void queryClient.invalidateQueries({ queryKey: ["party-inventory"] });
  void queryClient.invalidateQueries({ queryKey: ["items"] });
}

async function handleLootRollChoose({ messageId, choice }: { messageId: string; choice: LootRollChoice }) {
  const partyMemberId = auth.linkedPartyMemberId;
  if (!partyMemberId) return;
  try {
    refreshAfterRoll(await chooseLootRoll(messageId, partyMemberId, choice));
  } catch (e) {
    reportChatFailure(e, "enter that roll, it may have closed");
  }
}

async function handleLootRollEnd({ messageId }: { messageId: string }) {
  try {
    refreshAfterRoll(await resolveLootRoll(messageId));
  } catch (e) {
    reportChatFailure(e, "end the roll");
  }
}

async function handleClaimCurrency({ messageId }: { messageId: string }) {
  const msg = messages.value.find(m => m.id === messageId);
  if (!msg || msg.type !== 'currency_drop') return;
  const meta = msg.metadata as CurrencyDropMetadata;
  if (meta.claimed_by_user_id) return;

  const partyMemberId = auth.linkedPartyMemberId ?? null;
  const claimerName = resolveClaimerName();

  // claim_currency_drop now credits the claimer's purse atomically inside the
  // same transaction that stamps the claim (clamped to non-negative ints), so a
  // tab close / network drop can no longer mark it claimed yet lose the coins.
  try {
    await claimCurrencyDrop(messageId, claimerName, partyMemberId);
  } catch {
    return; // lost the race (already claimed) or RLS denied — nothing credited
  }
  void queryClient.invalidateQueries({ queryKey: ["party"] });
}

async function handleSendVendorOffer(payload: { description: string; itemName: string | null; itemId: string | null; price: Coins }) {
  try {
    await sendVendorOffer(payload.description, payload.itemName, payload.itemId, payload.price);
  } catch (e) {
    reportChatFailure(e, "post the offer to the chat");
  }
}

async function handlePayVendorOffer({ messageId }: { messageId: string }) {
  const msg = messages.value.find(m => m.id === messageId);
  if (!msg || msg.type !== 'vendor_offer') return;
  const meta = msg.metadata as VendorOfferMetadata;
  if (meta.paid_by_user_id) return;

  const partyMemberId = auth.linkedPartyMemberId ?? null;
  const member = partyMemberId ? (party.value ?? []).find(m => m.id === partyMemberId) : null;
  if (!member) return;

  if (!canAfford(member.coins, meta.price, currency.value)) return; // button is already disabled

  // Read the item before any money moves: its flags decide whether it is a service or
  // arrives identified, and the reactive map can lag a refetch. A failed read aborts here.
  let vendorVaultItem: Item | undefined;
  try {
    const offered = offerItemRef(meta);
    vendorVaultItem = offered ? await resolveItemById(queryClient, namedItems.value, offered) : undefined;
  } catch (e) {
    reportChatFailure(e, "pay for that");
    return;
  }

  const payerName = resolveClaimerName();
  try {
    await claimVendorOffer(messageId, payerName, partyMemberId);
  } catch (e) {
    // claim_vendor_offer debits the payer itself, with change, so a throw means
    // nothing was charged: lost the race, not enough coin, or not a DM's offer.
    reportChatFailure(e, "pay for that");
    return;
  }

  void queryClient.invalidateQueries({ queryKey: ["party"] });
  const isService = vendorVaultItem?.item_type === "service";
  if (!meta.item_name || isService) return;
  await addInventoryItem({
    name: meta.item_name, quantity: 1, ...itemRefColumns(offerItemRef(meta)),
    carried_by: partyMemberId,
    location: 'backpack', slot: null,
    is_container: false, container_id: null,
    is_attuned: false, is_equipped: false, notes: null,
    is_identified: !vendorVaultItem || vendorVaultItem.rarity === 'mundane',
  });
}

async function handleBuyPlayerOffer({ messageId }: { messageId: string }) {
  const msg = messages.value.find(m => m.id === messageId);
  if (!msg || msg.type !== 'player_offer') return;
  const meta = msg.metadata as PlayerOfferMetadata;
  if (meta.sold_to_user_id || meta.sold_to_name) return;

  const buyerName = resolveClaimerName();
  const buyerPartyMemberId = auth.isDM ? null : (auth.linkedPartyMemberId ?? null);

  try {
    // One atomic RPC does the whole exchange server-side: credit the seller
    // (which RLS blocks a fellow player from doing directly), debit the buyer,
    // and transfer the item. A throw means the sale did not happen (lost race,
    // insufficient funds, or not authorized) — nothing was charged.
    await claimPlayerOffer(messageId, buyerName, buyerPartyMemberId);
  } catch {
    return;
  }

  // Money + item moved server-side; refresh the buyer's own caches. The seller's
  // client refetches its party on the party_members ring.
  void queryClient.invalidateQueries({ queryKey: ["party"] });
  void queryClient.invalidateQueries({ queryKey: ["party-inventory"] });
}

async function handleSend({
  text,
  recipientUserId,
  mentions,
}: {
  text: string;
  recipientUserId: string | null;
  mentions: StoredMention[];
}): Promise<boolean> {
  try {
    return await sendChatLine({
      mightBeAnswered: mightBeAnswered(party.value ?? []),
      ensureAiNotice,
      post: () => sendMessage(text, recipientUserId, mentions),
      askCharacterReply: (id) => void askCharacterReply(id),
    });
  } catch (e) {
    reportMessageFailure(e, recipientUserId !== null);
    return false;
  }
}
async function handleRoll({
  result,
  recipientUserId,
}: {
  result: RollResult;
  recipientUserId: string | null;
}) {
  try {
    await sendRoll(result, recipientUserId);
  } catch (e) {
    reportMessageFailure(e, recipientUserId !== null);
  }
}

async function handleClaimLootChest({ messageId, atomId }: { messageId: string; atomId: string }) {
  // The RPC handles all of: row lock, member check, empty check, "already
  // claimed" check, and atomic claim append. We just need to surface a name
  // for the chest log + add the claimed item to the player's inventory.
  const msg = messages.value.find(m => m.id === messageId);
  if (!msg || msg.type !== 'loot_chest') return;
  const meta = msg.metadata as LootChestMetadata;
  const atom = meta.rolled_atoms?.find(a => a.atom_id === atomId);
  if (!atom) return;

  const partyMemberId = auth.linkedPartyMemberId ?? null;
  // Both item and currency rewards need a linked character to receive them (the
  // item goes to inventory, the coins to the character's wallet). Guard BEFORE the
  // claim RPC so an undeliverable claim never stamps the atom and destroys the
  // reward for everyone.
  if (!partyMemberId) return;
  const claimerName =
    (members.value ?? []).find(m => m.user_id === auth.user?.id)?.display_name
    || (party.value ?? []).find(p => p.id === partyMemberId)?.name
    || "Someone";

  // Read the item before the claim stamps the atom: the container flag comes from its
  // tags, and the reactive map can lag a refetch. A failed read leaves the atom unclaimed.
  let vaultItem: Item | undefined;
  if (atom.type !== 'currency' && atom.item_id) {
    try {
      vaultItem = await resolveItemById(queryClient, namedItems.value, atom.item_id);
    } catch (e) {
      reportChatFailure(e, "claim that from the chest");
      return;
    }
  }

  try {
    await claimLootChestAtom(messageId, atomId, claimerName);
  } catch (e) {
    // Losing the race is normal: another player's click took the lock first
    // (claim_loot_chest_atom raises these two), and the chest re-renders from
    // realtime. Anything else is a real failure.
    const message = postgrestMessage(e);
    const lostRace = message === "Item already claimed" || message === "Chest is empty";
    if (lostRace) toast.info("Someone else claimed that first.");
    else reportChatFailure(e, "claim that from the chest");
    return;
  }

  // Currency atoms pay the character's wallet; only item atoms become inventory rows.
  if (atom.type === 'currency') {
    const member = (party.value ?? []).find(p => p.id === partyMemberId);
    if (!member) return;
    // Only this campaign's coins can be paid; a chest rolled under another currency
    // may carry others, and a chest left with nothing credits nothing.
    const coins = knownCoins(atom.coins ?? {}, currency.value);
    if (!hasCoins(coins)) return;
    await adjustPurse({ memberId: member.id, delta: coins });
    return;
  }

  // Item atom → inventory. Mirrors the item_drop claim path (Vault ref optional,
  // container flag from tags, identified state inferred from rarity).
  {
    // Flags come from the rolled atom (captured from the source item), not the
    // claimer's vault cache — same identification/container leak as item_drop.
    await addInventoryItem({
      name: atom.item_name ?? "",
      quantity: 1,
      ...itemRefColumns(atom.item_id ?? null),
      carried_by: partyMemberId,
      location: 'backpack',
      slot: null,
      is_container: atom.item_is_container ?? (vaultItem?.tags.includes("container") ?? false),
      container_id: null,
      is_attuned: false,
      is_equipped: false,
      notes: null,
      is_identified: atom.item_rarity === 'mundane',
    });
  }
}

async function handleClaimToNpc({ messageId, npcId, npcName }: { messageId: string; npcId: string; npcName: string }) {
  const msg = messages.value.find(m => m.id === messageId);
  if (!msg || msg.type !== 'item_drop') return;
  const meta = msg.metadata as ItemDropMetadata;
  if (meta.claimed_by_user_id) return;

  // With a p_npc_id, claim_item_drop inserts the npc_inventory row itself (atomic
  // with the claim stamp), so no post-hoc write is needed.
  try {
    await claimItemDrop(messageId, npcName, null, npcId);
  } catch {
    return;
  }
  void queryClient.invalidateQueries({ queryKey: ["npc-inventory"] });
}

async function handleDeleteAll() {
  if (!confirm("Delete all messages in this chat? This cannot be undone.")) return;
  try {
    await deleteAllMessages();
  } catch (e) {
    reportChatFailure(e, "delete the messages");
  }
}

async function handleDelete(id: string) {
  try {
    await deleteMessage(id);
  } catch (e) {
    reportChatFailure(e, "delete the message");
  }
}
</script>

<style scoped>
.tab-fade-enter-active,
.tab-fade-leave-active {
  transition:
    opacity 0.15s ease,
    transform 0.15s ease;
}
.tab-fade-enter-from,
.tab-fade-leave-to {
  opacity: 0;
  transform: translateX(0.5rem);
}

.slide-up-enter-active,
.slide-up-leave-active {
  transition: transform 0.25s ease;
}
.slide-up-enter-from,
.slide-up-leave-to {
  transform: translateY(100%);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

/* Chat tab drag */
button[title="Open chat"] {
  cursor: grab;
}
button[title="Open chat"]:active {
  cursor: grabbing;
}
</style>
