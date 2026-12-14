<template>
  <div class="flex items-center gap-1.5 flex-wrap">
    <AppButton
      v-if="!bare"
      as="span"
      variant="tinted"
      :tone="recharge === 'short' || recharge === 'turn' ? 'caution' : 'info'"
      emphasis="soft"
      size="xs"
      class="shrink-0"
      :label="RECHARGE_LABEL[recharge]"
    />

    <span v-if="remaining === 'unlimited'" class="text-label text-muted-foreground">Unlimited</span>

    <!-- A pool is spent in amounts (Lay on Hands, Ki, Sorcery Points). -->
    <template v-else-if="pool">
      <span class="text-heading-sm text-foreground shrink-0">{{ remaining }} / {{ max }}</span>
      <template v-if="!readonly">
        <template v-if="spending">
          <AppInput
            v-model.number="amount"
            type="number"
            size="xs"
            tone="muted"
            align="center"
            min="1"
            :max="remaining"
            class="w-14"
            :aria-label="`${label} to spend`"
          />
          <AppButton
            variant="subtle"
            size="sm"
            class="pointer-coarse:min-h-11"
            label="Spend"
            :disabled="!amountValid"
            @click="confirmSpend"
          />
          <AppButton variant="subtle" size="sm" class="pointer-coarse:min-h-11" label="Cancel" @click="spending = false" />
        </template>
        <template v-else>
          <AppButton variant="subtle" size="sm" class="pointer-coarse:min-h-11" label="Spend" :disabled="remaining <= 0" @click="openSpend" />
          <AppButton
            variant="subtle"
            size="icon-xs"
            class="pointer-coarse:size-11"
            label="+"
            :aria-label="`Restore one ${label}`"
            :disabled="remaining >= maxNumber"
            @click="emit('restore', 1)"
          />
        </template>
      </template>
    </template>

    <UsePips
      v-else-if="showsPips(pool, max)"
      :label="label"
      :max="maxNumber"
      :used="maxNumber - (remaining as number)"
      :readonly="readonly"
      @set-used="onPipTap"
    />

    <template v-else>
      <AppButton
        v-if="!readonly"
        variant="subtle"
        size="icon-xs"
            class="pointer-coarse:size-11"
        label="−"
        :aria-label="`Spend one ${label}`"
        :disabled="remaining <= 0"
        @click="emit('spend', 1)"
      />
      <span class="text-heading-sm text-foreground min-w-10 text-center">{{ remaining }} / {{ max }}</span>
      <AppButton
        v-if="!readonly"
        variant="subtle"
        size="icon-xs"
            class="pointer-coarse:size-11"
        label="+"
        :aria-label="`Restore one ${label}`"
        :disabled="remaining >= maxNumber"
        @click="emit('restore', 1)"
      />
    </template>
  </div>
</template>

<script lang="ts">
import type { Recharge } from "@/rules/features/mechanics.types";

export const RECHARGE_LABEL: Record<Recharge, string> = {
  short: "Short rest",
  long: "Long rest",
  turn: "Each turn",
  dawn: "Dawn",
};

/** More rings than this are slower to read than a number. */
const MAX_PIPS = 6;

/** A counted feature with few uses draws pips; a pool spent in amounts, a large count or an unlimited one does not. */
export function showsPips(pool: boolean, max: number | "unlimited"): boolean {
  return !pool && max !== "unlimited" && max <= MAX_PIPS;
}
</script>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import UsePips from "@/components/common/controls/UsePips.vue";

/**
 * A feature's uses (#976): pips for a count, an amount for a pool. Shared by
 * the Features tab and the encounter runner so both read and spend the same
 * way; the caller does the writing through `useFeatureUses`.
 */
const {
  label,
  remaining,
  max,
  recharge,
  pool,
  readonly = false,
  bare = false,
} = defineProps<{
  label: string;
  remaining: number | "unlimited";
  max: number | "unlimited";
  recharge: Recharge;
  pool: boolean;
  readonly?: boolean;
  /** Without the recharge chip, where the row's own caption says it. */
  bare?: boolean;
}>();

const emit = defineEmits<{ spend: [amount: number]; restore: [amount: number] }>();

const maxNumber = computed(() => (max === "unlimited" ? Number.POSITIVE_INFINITY : max));

const spending = ref(false);
const amount = ref(1);
const amountValid = computed(
  () => remaining !== "unlimited" && Number.isInteger(amount.value) && amount.value >= 1 && amount.value <= remaining,
);

/** The pips answer with a spent count; the caller takes a change. Only called for a numeric `remaining`. */
function onPipTap(used: number) {
  if (remaining === "unlimited") return;
  const change = used - (maxNumber.value - remaining);
  if (change > 0) emit("spend", change);
  else emit("restore", -change);
}

function openSpend() {
  amount.value = 1;
  spending.value = true;
}

function confirmSpend() {
  if (!amountValid.value) return;
  emit("spend", amount.value);
  spending.value = false;
}
</script>
