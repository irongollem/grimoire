<template>
  <div class="flex flex-col gap-2 rounded-lg border border-border bg-card/50 px-4 py-3">
    <span class="text-eyebrow text-muted-foreground">{{ label }}</span>
    <LibraryGearPicker :model-value="loadout.items" @update:model-value="loadout = { ...loadout, items: $event }" />
    <CoinInput v-model="coins" />
    <p v-if="unavailable.length" class="text-caption text-muted-foreground">
      This choice also keeps {{ unavailable.join(", ") }} from another currency.
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import LibraryGearPicker from "@/components/items/LibraryGearPicker.vue";
import CoinInput from "@/components/currency/CoinInput.vue";
import { useCurrency } from "@/composables/currency/useCurrency";
import { addCoins, coinParts, type Coins } from "@/lib/currency/currency";
import { coinText } from "@/lib/currency/coinText";
import type { BackgroundLoadout } from "@/types/background.types";

defineProps<{ label: string }>();
const loadout = defineModel<BackgroundLoadout>({ required: true });
const { currency, parsePrice } = useCurrency();
// The background may travel between campaigns. Editing a recognised coin must leave the others intact.
const unavailable = computed(() => loadout.value.coins.filter((entry) => parsePrice(entry) === null));
const coins = computed<Coins>({
  get: () => loadout.value.coins.reduce<Coins>((total, entry) => addCoins(total, parsePrice(entry) ?? {}), {}),
  set: (value) => {
    const amounts = coinParts(value, currency.value).map(({ count, denomination }) => coinText(count, denomination, currency.value));
    loadout.value = { ...loadout.value, coins: [...amounts, ...unavailable.value] };
  },
});
</script>
