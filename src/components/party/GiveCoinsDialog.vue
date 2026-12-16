<template>
  <AppModal :open="open" size="sm" :backdrop-dismiss="false" @close="emit('close')">
    <ModalHeader title="Give coins" header-class="pb-3" />

    <div class="flex flex-col gap-3 px-5 pt-3 pb-2">
      <!-- Coin that already has an amount (an encounter's pool) is shown, not asked for again. -->
      <p v-if="coins" class="text-heading-sm font-semibold text-foreground">
        {{ label ? `${label}: ` : "" }}{{ formatCoins(whole) }}
      </p>
      <div v-else class="flex flex-wrap items-center gap-2">
        <AppInput
          v-model="amount"
          type="number"
          min="0"
          step="1"
          size="body"
          inputmode="numeric"
          aria-label="Amount"
          class="w-28 pointer-coarse:min-h-11"
        />
        <SegmentedControl
          v-model="coinKey"
          :options="coinOptions"
          aria-label="Coin"
          wrap
          class="pointer-coarse:[&>button]:min-h-11 pointer-coarse:[&>button]:min-w-11"
        />
      </div>

      <fieldset class="flex flex-col gap-1">
        <legend class="sr-only">How the coin is given</legend>

        <label v-for="row in rows" :key="row.value" class="flex cursor-pointer items-start gap-2.5 rounded-md p-1 pointer-coarse:min-h-11 hover:bg-muted/50">
          <input v-model="how" type="radio" name="give-coins-how" class="mt-1 shrink-0" :value="row.value" />
          <span class="min-w-0 flex-1">
            <span class="block text-body font-semibold text-foreground">{{ row.title }}</span>
            <span v-if="row.hint" class="block text-caption text-muted-foreground">{{ row.hint }}</span>
          </span>
        </label>
      </fieldset>

      <label v-if="how === 'hero'" class="flex flex-col gap-1">
        <span class="text-label text-muted-foreground">To</span>
        <AppSelect v-model="heroId" block aria-label="Give coins to" class="pointer-coarse:min-h-11">
          <option value="" disabled>Choose who…</option>
          <option v-for="m in party" :key="m.id" :value="m.id">{{ m.name }}</option>
        </AppSelect>
      </label>
    </div>

    <div class="flex justify-start gap-2 px-5 pb-4 pt-2">
      <AppButton
        variant="primary"
        size="md"
        class="pointer-coarse:min-h-11"
        :loading="busy"
        :disabled="!canGive"
        :label="hasCoins ? `Give ${formatCoins(whole)}` : 'Give'"
        @click="submit"
      />
      <AppButton variant="subtle" size="md" class="pointer-coarse:min-h-11" label="Cancel" @click="emit('close')" />
    </div>
    <p v-if="how === 'split' && splitting && leftText" class="px-5 pb-4 text-caption text-muted-foreground">
      The coin that does not divide stays with the DM: {{ formatCoins(whole) }} split {{ heroCount }} ways is {{ formatCoins(splitting.each) }} each, {{ leftText }} left over.
    </p>
  </AppModal>
</template>

<script setup lang="ts">
/**
 * The DM's "Give coins" (#1437 t7, frame Loot): one amount, three ways to hand it over. Split it between
 * the party (each purse, the remainder stays with the DM), leave one pile for the first to take, or give it
 * to one hero. The split is said out loud before the button is pressed, from `splitEvenly`, the same sum
 * `split_coins` does on the server.
 */
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { useCampaignMessages, wholeCoins } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { useCurrency } from "@/composables/currency/useCurrency";
import { useToast } from "@/composables/useToast";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { hasCoins as coinsPresent, type Coins } from "@/lib/currency/currency";
import { splitEvenly } from "@/lib/currency/coinSplit";

const { open, coins, label } = defineProps<{
  open: boolean;
  /** Exactly these coins are given, mixed or not; without them the DM types one amount of one coin. */
  coins?: Coins;
  /** What the chat card calls the coin. */
  label?: string;
}>();
const emit = defineEmits<{ close: []; given: [] }>();

type How = "split" | "pile" | "hero";

const { currency, formatCoins } = useCurrency();
const { data: party } = useActiveParty(() => open);
const { sendCurrencyDrop, splitCoins, giveCoinsTo } = useCampaignMessages();
const { reportChatFailure } = useChatSendFailure();
const toast = useToast();

const amount = ref("");
const coinKey = ref(currency.value.default_key);
const how = ref<How>("split");
const heroId = ref("");
const busy = ref(false);

// Smallest coin first, as the frame draws the tabs; the config lists the highest first.
const coinOptions = computed(() => [...currency.value.denominations].reverse().map((d) => ({ value: d.key, label: d.abbr })));

// Each opening is a fresh question, not the last answer.
watch(() => open, (isOpen) => {
  if (!isOpen) return;
  amount.value = "";
  coinKey.value = currency.value.default_key;
  how.value = "split";
  heroId.value = "";
});

const whole = computed(() => wholeCoins(coins ?? { [coinKey.value]: Number(amount.value) }));
const hasCoins = computed(() => coinsPresent(whole.value));
const heroCount = computed(() => party.value?.length ?? 0);
// Null when there is nobody to split between or nothing to split.
const splitting = computed(() => {
  if (!heroCount.value || !hasCoins.value) return null;
  const s = splitEvenly(whole.value, heroCount.value);
  return coinsPresent(s.each) ? s : null;
});
const leftText = computed(() => (splitting.value && coinsPresent(splitting.value.left) ? formatCoins(splitting.value.left) : ""));

const splitHint = computed(() => {
  if (!heroCount.value) return "There are no heroes to split between.";
  if (!hasCoins.value) return "Straight into every living purse";
  if (!splitting.value) return `Too little to split between ${heroCount.value} heroes.`;
  return `${formatCoins(splitting.value.each)} each to ${heroCount.value} heroes, straight into their purses`;
});
const rows = computed<{ value: How; title: string; hint: string | null }[]>(() => [
  { value: "split", title: "Split between the party", hint: splitHint.value },
  { value: "pile", title: "One pile, first to take", hint: "The first to tap adds it to their purse" },
  { value: "hero", title: "To one hero", hint: null },
]);

const canGive = computed(() => {
  if (busy.value || !hasCoins.value) return false;
  if (how.value === "split") return splitting.value !== null;
  if (how.value === "hero") return heroId.value !== "";
  return true;
});

async function submit() {
  if (!canGive.value) return;
  busy.value = true;
  try {
    if (how.value === "split") await splitCoins(whole.value, label);
    else if (how.value === "hero") await giveCoinsTo(heroId.value, whole.value, label);
    else await sendCurrencyDrop(whole.value, label);
    // The purses and the chat are elsewhere: say the give happened, as "Give to…" does.
    toast.success(how.value === "pile" ? "Dropped to the table" : "Coins given");
    emit("given");
    emit("close");
  } catch (e) {
    // Stays open: the DM's amount is still there to try again.
    reportChatFailure(e, "give the coins");
  } finally {
    busy.value = false;
  }
}
</script>
