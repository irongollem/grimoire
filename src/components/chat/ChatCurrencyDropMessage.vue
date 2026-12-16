<template>
  <div
    class="max-w-[90%] rounded-lg border overflow-hidden"
    :class="
      meta.claimed_by_user_id
        ? 'border-border bg-muted/40'
        : 'border-tone-caution/30 bg-tone-caution/5'
    "
  >
    <div class="px-3 py-2 border-b border-border/50 flex items-center gap-2">
      <IconCoins class="h-3.5 w-3.5 text-ink-caution shrink-0" />
      <span class="text-label text-muted-foreground">
        {{ senderName }} {{ meta.split ? "split currency" : "dropped currency" }}
      </span>
    </div>
    <div class="px-3 py-2.5">
      <p
        v-if="meta.label"
        class="text-label-lg font-semibold text-foreground mb-1"
      >{{ meta.label }}</p>
      <div class="mb-1">
        <CoinAmount :coins="meta.coins" />
      </div>
      <!-- A split is already in the purses, stamped claimed by the DM: nobody claims or "added" it. -->
      <template v-if="meta.split">
        <p class="text-caption text-muted-foreground">
          <template v-if="meta.split.members.length === 1">
            {{ money(meta.split.share) }} to 1 hero, straight into their purse
          </template>
          <template v-else>
            {{ money(meta.split.share) }} to each of {{ meta.split.members.length }} heroes, straight into their purses
          </template>
        </p>
        <p v-if="money(meta.split.remainder)" class="text-caption text-muted-foreground">
          {{ money(meta.split.remainder) }} stayed with the DM
        </p>
      </template>
      <div
        v-else-if="meta.claimed_by_user_id"
        class="text-caption text-muted-foreground italic"
      >
        Added to purse by {{ meta.claimed_by_name }}
      </div>
      <AppButton
        v-else-if="canClaim"
        variant="tinted"
        tone="caution"
        emphasis="soft"
        size="xs"
        class="mt-2 pointer-coarse:min-h-11"
        label="Add to Purse"
        @click="emit('claim-currency', { messageId })"
      />
      <p class="text-caption-sm text-muted-foreground/50 mt-1.5">
        {{ timeLabel }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { IconCoins } from '@/lib/icons';
import AppButton from '@/components/common/controls/AppButton.vue';
import CoinAmount from '@/components/currency/CoinAmount.vue';
import { useCurrency } from '@/composables/currency/useCurrency';
import { formatCoins, type Coins } from '@/lib/currency/currency';
import type { CurrencyDropMetadata } from '@/types/chat.types';

const {
  messageId,
  meta,
  senderName,
  canClaim,
  timeLabel,
} = defineProps<{
  messageId: string;
  meta: CurrencyDropMetadata;
  senderName: string | null;
  /** True when the viewer is not the sender and has a linked party member. */
  canClaim: boolean;
  timeLabel: string;
}>();

const emit = defineEmits<{
  'claim-currency': [payload: { messageId: string }];
}>();

const { currency } = useCurrency();
const money = (amount: Coins) => formatCoins(amount, currency.value);
</script>
