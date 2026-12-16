<template>
  <AskAdvisorShell advisor="treasure-budget" title="Treasure budget" :headline="headline" :working="working" :apply-label="null">
    <div class="flex flex-col gap-3">
      <label class="flex flex-col gap-1" data-testid="advisor-treasure-tier">
        <span class="text-eyebrow uppercase text-muted-foreground">Tier of play</span>
        <AppSelect v-model="tierPick" size="lg">
          <option v-for="t in LOOT_TIERS" :key="t.tier" :value="Number(t.tier)">{{ t.levels }}</option>
        </AppSelect>
        <span v-if="partyLevel !== null" class="text-caption text-muted-foreground" data-testid="advisor-treasure-party">Your party averages level {{ partyLevel }}, which is tier {{ partyTier }}.</span>
      </label>
      <div class="flex flex-col gap-1" data-testid="advisor-treasure-kind">
        <span class="text-eyebrow uppercase text-muted-foreground">Treasure of</span>
        <SegmentedControl v-model="kind" :options="KIND_OPTIONS" size="md" block />
      </div>
    </div>
    <template v-if="kind === 'hoard'" #foot>
      <AppButton variant="primary" size="md" class="w-full" label="Roll a hoard" data-testid="advisor-treasure-roll" @click="rollHoard" />
    </template>
  </AskAdvisorShell>
</template>

<script setup lang="ts">
/**
 * The Treasure budget advisor (#1449 round 5, design frame 05): a tier of play and a hoard or one creature's pocket give the coins and
 * items to hand out, in the campaign's own coins. It is a form with a live answer: free, no model. Every number comes from
 * `systems/dnd5e/treasure/treasureBudget`, the same data the Hoard card rolls from, so the range stated here is the range a
 * roll lands in. A hoard's foot is Roll a hoard, which opens the Hoard card with this tier filled in; an individual has no
 * card to roll, so it has no foot and the working says so. The tier starts from the party's average level when it has one.
 */
import { computed, ref } from "vue";
import { LOOT_TIERS } from "@edge-shared/agent/askGenerators/shared";
import AskAdvisorShell from "@/components/ask/AskAdvisorShell.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useCurrency } from "@/composables/currency/useCurrency";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import type { AskItem } from "@/composables/ask/askItems";
import { tierForLevel, coinBudget, coinWords, itemBudget, type HoardTier, type TreasureKind } from "@/systems/dnd5e/treasure/treasureBudget";
import { ITEM_RARITY_LABELS } from "@/types/item.types";

defineProps<{ item: Extract<AskItem, { kind: "advisor" }> }>();

const KIND_OPTIONS: { value: TreasureKind; label: string }[] = [
  { value: "hoard", label: "Hoard" },
  { value: "individual", label: "Individual" },
];

const { currency } = useCurrency();
const { open: openGenerator } = useOpenGenerator();
const party = useActiveParty();

/** The party's average level, rounded as the Hoard card's Auto does; null with no party. */
const partyLevel = computed(() => {
  const levels = (party.data.value ?? []).map((m) => m.level);
  return levels.length === 0 ? null : Math.round(levels.reduce((sum, l) => sum + l, 0) / levels.length);
});
const partyTier = computed(() => (partyLevel.value === null ? null : tierForLevel(partyLevel.value)));

/** The DM's own pick, until they make one the party's tier stands (tier 1 with no party). */
const picked = ref<HoardTier | null>(null);
const tierPick = computed<HoardTier>({
  get: () => picked.value ?? partyTier.value ?? 1,
  set: (tier) => { picked.value = tier; },
});
const kind = ref<TreasureKind>("hoard");

const coins = computed(() => coinBudget(tierPick.value, kind.value));
const items = computed(() => itemBudget(tierPick.value, kind.value));
const typicalCoins = computed(() => coinWords(coins.value.typical, currency.value));

const itemCountWords = computed(() => (items.value.min === items.value.max ? `${items.value.max}` : `${items.value.min} to ${items.value.max}`));

const headline = computed(() => {
  if (kind.value === "individual") return typicalCoins.value === null ? "No coin number" : `About ${typicalCoins.value}`;
  const count = `${itemCountWords.value} item${items.value.max === 1 ? "" : "s"}`;
  return typicalCoins.value === null ? `About ${count}` : `About ${typicalCoins.value} and ${count}`;
});

const rarityWords = computed(() => items.value.rarities.map((r) => `${ITEM_RARITY_LABELS[r.rarity]} ${r.percent}%`).join(", "));

const working = computed<string[]>(() => {
  const low = coinWords(coins.value.low, currency.value);
  const high = coinWords(coins.value.high, currency.value);
  const coinLine =
    low === null || high === null
      ? "Your coins cannot write a price coin, so no coin number is given."
      : `Coins: ${low} to ${high}, ${typicalCoins.value} on average.`;
  if (kind.value === "individual") {
    const itemLine = `Items: a ${items.value.chance} in 100 chance of one ${ITEM_RARITY_LABELS[items.value.rarities[0].rarity]} item.`;
    return [coinLine, itemLine, "One creature's pocket, a tenth of a hoard's coins. There is no Individual hoard card to roll."];
  }
  return [coinLine, `Items: ${itemCountWords.value}, each ${rarityWords.value}.`, "Our own rule, not the Dungeon Master's Guide's tables."];
});

/** Opens the Hoard card with this tier filled in and nothing else. */
function rollHoard() {
  openGenerator("hoard", { inputs: { tier: String(tierPick.value) } });
}
</script>
