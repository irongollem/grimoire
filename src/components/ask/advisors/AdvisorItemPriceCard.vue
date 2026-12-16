<template>
  <AskAdvisorShell
    advisor="item-price"
    title="Item price"
    :headline="headline"
    :working="working"
    :apply-label="applyLabel"
    @apply="apply(suggested ?? '')"
  >
    <div class="flex flex-col gap-3">
      <label class="flex flex-col gap-1" data-testid="advisor-item-price-rarity">
        <span class="text-eyebrow uppercase text-muted-foreground">Rarity</span>
        <AppSelect v-model="rarity" size="lg">
          <option v-for="r in ITEM_RARITIES" :key="r" :value="r">{{ ITEM_RARITY_LABELS[r] }}</option>
        </AppSelect>
      </label>
      <AppCheckbox v-model="consumable" label-role="label-lg" label="CONSUMABLE (USED UP)" data-testid="advisor-item-price-consumable" />
    </div>
  </AskAdvisorShell>
</template>

<script setup lang="ts">
/**
 * The Item price advisor (#1449 round 5, design frame 05): a rarity and whether the item is used up give the guideline price in
 * the campaign's own coins. It is a form with a live answer: free, no model. The numbers are one table (`rarityPriceHints`);
 * a coin set that cannot write them gets the rarity's words and no number. The guideline has no range and no attunement
 * adjustment, so the card has neither a range line nor an attunement box. Opened from an item's editor it starts from that item's
 * rarity and type, and Apply writes the price into its Cost field (nothing is saved).
 */
import { computed, ref } from "vue";
import AskAdvisorShell from "@/components/ask/AskAdvisorShell.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { useAdvisorTarget } from "@/ai/ask/useAdvisorTarget";
import type { AskItem } from "@/composables/ask/askItems";
import { useCurrency } from "@/composables/currency/useCurrency";
import { coinValue, parsePrice } from "@/lib/currency/currency";
import { advisorMeta } from "@/lib/ask/askAdvisor";
import { rarityPriceAdvice, type ItemPriceContext } from "@/systems/dnd5e/currency/rarityPriceHints";
import { ITEM_RARITIES, ITEM_RARITY_LABELS, type ItemRarity } from "@/types/item.types";

const props = defineProps<{ item: Extract<AskItem, { kind: "advisor" }> }>();

const { bound, start, apply } = useAdvisorTarget<string, ItemPriceContext>(advisorMeta("item-price").fillerId, () => props.item.target);
const { currency } = useCurrency();

const from = start();
const rarity = ref<ItemRarity>(ITEM_RARITIES.find((r) => r === from?.rarity) ?? "rare");
const consumable = ref(from?.consumable ?? false);

/** Thousands are grouped for reading ("200,000 gp", as the editor's hint writes it); the value Apply writes stays plain. */
const say = (price: string) => price.replace(/\d{4,}/g, (n) => Number(n).toLocaleString("en-US"));

/** The editor's Cost when the card opened ("" when none). */
const currentCost = (from?.cost ?? "").trim();

const advice = computed(() => rarityPriceAdvice(rarity.value, consumable.value, currency.value));
const label = computed(() => ITEM_RARITY_LABELS[rarity.value]);
const suggested = computed(() => (advice.value.kind === "price" ? advice.value.price : null));

/** The Cost already says the suggested price (compared as coin value, so "4000 gp" and "4,000 GP" agree). */
const costMatches = computed(() => {
  if (!currentCost || suggested.value === null) return false;
  const a = parsePrice(currentCost, currency.value);
  const b = parsePrice(suggested.value, currency.value);
  return a !== null && b !== null && coinValue(a, currency.value) === coinValue(b, currency.value);
});

const applyLabel = computed(() => {
  if (!bound.value || suggested.value === null || costMatches.value) return null;
  return currentCost ? `Replace cost with ${say(suggested.value)}` : `Apply to item (${say(suggested.value)})`;
});

const headline = computed(() => {
  const a = advice.value;
  if (a.kind === "price") return `Suggested: ${say(a.price)}`;
  if (a.kind === "market") return "Market price";
  if (a.kind === "priceless") return "Priceless";
  return "No price to suggest";
});

const working = computed<string[]>(() => {
  const lines = priceLines();
  if (bound.value && currentCost) lines.push(`Now: ${say(currentCost)}.`);
  if (costMatches.value) lines.push("Cost already matches.");
  return lines;
});

function priceLines(): string[] {
  const a = advice.value;
  if (a.kind === "price") {
    return a.consumable
      ? [`${label.value} item: ${say(a.rarityPrice)}.`, `Used up, so half of that: ${say(a.price)}.`]
      : [`${label.value} item: ${say(a.price)}.`, "Tick consumable if it is used up: it is then worth half."];
  }
  if (a.kind === "market") return ["A mundane thing sells at its market price: look it up in the gear tables."];
  if (a.kind === "priceless") return ["An artifact is not for sale; name its price in a quest, not in coins."];
  if (a.kind === "no-coins") return [`${label.value} items have a guideline price in gold pieces, which your coins cannot write whole, so no price is suggested.`];
  return ["Pick a rarity."];
}
</script>
