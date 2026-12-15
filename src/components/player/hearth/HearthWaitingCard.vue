<template>
  <li class="flex flex-col gap-2 rounded-lg border border-l-4 border-border bg-card p-3" :class="tone.edge">
    <p class="text-eyebrow" :class="tone.ink">{{ row.eyebrow }}</p>

    <p class="flex flex-wrap items-baseline gap-x-2 text-body wrap-anywhere">
      <template v-if="split">
        <span class="font-semibold">{{ money(split.share) }} went into your purse</span>
        <span class="text-caption text-muted-foreground">your share of {{ money(coins!.coins) }}</span>
        <span v-if="coins!.label" class="text-caption text-muted-foreground">{{ coins!.label }}</span>
      </template>
      <template v-else-if="coins">
        <CoinAmount :coins="coins.coins" />
        <span v-if="coins.label" class="text-caption text-muted-foreground">{{ coins.label }}</span>
      </template>
      <template v-else-if="item">
        <span class="font-semibold">{{ item.item_name }}</span>
        <span v-if="item.quantity > 1" class="text-caption text-muted-foreground">
          {{ item.quantity_remaining ?? item.quantity }} of {{ item.quantity }} left
        </span>
        <QualityBadge v-if="item.quality" :quality="item.quality" size="sm" />
        <span v-if="item.item_rarity && !unidentified" class="text-caption text-muted-foreground">{{ itemRarityLabel(item.item_rarity) }}</span>
      </template>
      <template v-else>
        <span class="font-semibold">{{ row.title }}</span>
        <span v-if="row.detail" class="text-caption text-muted-foreground first-letter:uppercase">{{ row.detail }}</span>
      </template>
    </p>

    <div v-if="item && expanded" class="flex flex-col gap-1.5">
      <img v-if="art" :src="art" alt="" class="max-h-40 w-full rounded object-cover" />
      <p v-if="item.description" class="text-caption text-muted-foreground italic">{{ item.description }}</p>
      <ChatItemDropDetails v-if="detailsRef" :item-id="detailsRef" :unidentified="unidentified" />
    </div>

    <!-- The chat's own roll panel, its small buttons grown to a finger's size. -->
    <ChatLootRollPanel
      v-if="item?.roll"
      class="pointer-coarse:[&_button]:min-h-11"
      :message-id="row.messageId"
      :roll="item.roll"
      :claims="item.claims"
      :linked-party-member-id="memberId"
      @choose="emit('choose', $event.choice)"
    />

    <div class="flex flex-wrap gap-1.5">
      <AppButton
        v-if="item && !rollOpen"
        variant="primary"
        size="md"
        class="pointer-coarse:min-h-11"
        :label="takeLabel"
        :loading="busy"
        :disabled="busy"
        @click="emit('take')"
      />
      <AppButton
        v-else-if="row.drop?.kind === 'coins'"
        variant="primary"
        size="md"
        class="pointer-coarse:min-h-11"
        label="Add to purse"
        :loading="busy"
        :disabled="busy"
        @click="emit('claim-coins')"
      />
      <AppButton
        v-else-if="split"
        variant="subtle"
        size="md"
        class="pointer-coarse:min-h-11"
        label="Got it"
        :loading="busy"
        :disabled="busy"
        @click="emit('ack')"
      />
      <AppButton v-else-if="row.to" variant="subtle" size="md" class="pointer-coarse:min-h-11" :to="row.to" :label="row.action" />
      <!-- A chest and an offer are settled in the chat. -->
      <AppButton
        v-else-if="!item"
        variant="subtle"
        size="md"
        class="pointer-coarse:min-h-11"
        :label="row.drop?.kind === 'chest' ? 'Open chest' : row.action"
        @click="emit('open-chat')"
      />

      <template v-if="item">
        <AppButton
          v-if="hasDetails"
          variant="subtle"
          size="md"
          class="pointer-coarse:min-h-11"
          :label="expanded ? 'Hide details' : 'Show details'"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        />
        <!-- Taking the whole stack and sending it to the stash live on the chat card. -->
        <AppButton variant="link" size="md" class="pointer-coarse:min-h-11" :label="row.action" @click="emit('open-chat')" />
      </template>
    </div>
  </li>
</template>

<script setup lang="ts">
/**
 * One thing waiting on the Hearth (#1437 t7): a drop, coins, a split, a chest, an offer or a handout. It only draws
 * and asks; `HearthWaiting` makes the claims, through the same `useLootClaims` the chat card uses.
 */
import { computed, ref } from "vue";
import ChatItemDropDetails from "@/components/chat/ChatItemDropDetails.vue";
import ChatLootRollPanel from "@/components/chat/ChatLootRollPanel.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import CoinAmount from "@/components/currency/CoinAmount.vue";
import QualityBadge from "@/components/inventory/QualityBadge.vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { useCurrency } from "@/composables/currency/useCurrency";
import type { WaitingRow } from "@/composables/player/useHearthWaiting";
import { useLowArt } from "@/composables/useLowArt";
import { formatCoins, type Coins } from "@/lib/currency/currency";
import { inventoryItemRef } from "@/lib/itemRef";
import { dropIsIdentified } from "@/lib/items/dropIdentified";
import { itemRarityLabel } from "@/types/item.types";
import type { CurrencyDropMetadata, ItemDropMetadata, LootRollChoice } from "@/types/chat.types";

const { row, busy = false, memberId = null } = defineProps<{
  row: WaitingRow;
  /** A claim on this card is in flight. */
  busy?: boolean;
  /** Who would receive the loot; names my own pick in a Need or Greed roll. */
  memberId?: string | null;
}>();

const emit = defineEmits<{
  take: [];
  "claim-coins": [];
  ack: [];
  choose: [choice: LootRollChoice];
  "open-chat": [];
}>();

const item = computed(() => (row.drop?.kind === "item" ? (row.drop.message.metadata as ItemDropMetadata) : null));
const coins = computed(() =>
  row.drop?.kind === "coins" || row.drop?.kind === "split" ? (row.drop.message.metadata as CurrencyDropMetadata) : null,
);
const split = computed(() => (row.drop?.kind === "split" ? (coins.value?.split ?? null) : null));

const TONES = {
  loot: { edge: "border-l-tone-caution", ink: "text-ink-caution" },
  split: { edge: "border-l-tone-success", ink: "text-ink-success" },
  other: { edge: "border-l-tone-info", ink: "text-tone-info" },
} as const;
const tone = computed(() => {
  const kind = row.drop?.kind;
  if (kind === "split") return TONES.split;
  return kind === "item" || kind === "coins" || kind === "chest" ? TONES.loot : TONES.other;
});

const { currency } = useCurrency();
const money = (amount: Coins) => formatCoins(amount, currency.value);

const unidentified = computed(() => !!item.value && !dropIsIdentified(item.value));
const rollOpen = computed(() => item.value?.roll !== undefined && item.value.roll.resolved_at === null);
/** A drop with no list of takers is claimed whole, as the chat's "Claim" does. */
const takesAll = computed(() => item.value?.claims === undefined && (item.value?.quantity ?? 1) > 1);
/** The word says how much the tap takes: of a pile that is shared out, one; a single thing needs no count. */
const takeLabel = computed(() => {
  if (takesAll.value) return "Take all";
  return (item.value?.quantity ?? 1) > 1 ? "Take one" : "Take";
});

const { lowArt } = useLowArt();
const { shownArt } = useHideAiArt();
const art = computed(() => (lowArt.value ? null : shownArt(item.value?.image_url)));

/** The catalogue entry behind the drop. None while it is unidentified, since the entry says what it is. */
const detailsRef = computed(() => {
  const d = item.value;
  if (!d || d.is_identified === false) return null;
  return inventoryItemRef({ item_id: d.item_id, library_item_id: d.library_item_id ?? null, base_library_item_id: d.base_library_item_id ?? null });
});
const hasDetails = computed(() => !!(art.value || item.value?.description || detailsRef.value));
const expanded = ref(false);
</script>
