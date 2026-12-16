<template>
  <div class="flex flex-col gap-1">
    <!-- Empty state -->
    <p v-if="!totalCount" class="text-caption text-muted-foreground italic px-2 py-1">
      No loot added yet.
    </p>

    <!-- Linked items (grouped with qty) -->
    <div
      v-for="{ item, qty } in linkedItemGroups"
      :key="item.id"
      class="flex items-center gap-2 group rounded px-2 py-1.5 hover:bg-muted/40 transition-colors"
    >
      <IconPackage class="h-3.5 w-3.5 text-muted-foreground shrink-0" />
      <AppButton
        :to="`/vault/${entryIdOf(item.id)}`"
        variant="ghost"
        tone="primary"
        size="inline-body"
        class="flex-1 justify-start text-left text-foreground truncate"
        :label="item.name"
      />

      <!-- Qty controls -->
      <div class="flex items-center gap-1 shrink-0">
        <AppButton variant="ghost" fill="muted" size="icon-xs" :icon="IconMinus" icon-size="xs" aria-label="Decrease quantity" @click="decrementItem(item.id)" />
        <span class="text-label-lg font-bold text-foreground w-5 text-center">{{ qty }}</span>
        <AppButton variant="ghost" fill="muted" size="icon-xs" :icon="IconAdd" icon-size="xs" aria-label="Increase quantity" @click="incrementItem(item.id)" />
      </div>

      <span class="shrink-0 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
        <GiveToMenu
          :item="giveDescriptor(item, qty)"
          variant="ghost"
          size="icon-xs"
          icon-only
          @given="(count) => emit('given-item', { id: item.id, count })"
        />
      </span>
      <AppButton
        variant="ghost"
        tone="danger"
        size="icon-xs"
        :icon="IconClose"
        tooltip="Remove all"
        class="[@media(hover:hover)]:opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
        @click="removeAllOfItem(item.id)"
      />
    </div>

    <!-- Currency pools -->
    <div
      v-for="pool in currencyPools"
      :key="pool.id"
      class="rounded border border-border bg-muted/10 px-2 py-2 flex flex-col gap-1.5"
    >
      <div class="flex items-center gap-2">
        <AppInput
          :model-value="pool.label"
          tone="underline"
          size="caption"
          :block="false"
          class="flex-1"
          placeholder="Label (e.g. Iron Chest)…"
          @update:model-value="(v) => updatePool(pool.id, 'label', v)"
        />
        <AppButton
          variant="link"
          tone="caution"
          size="inline-xs"
          :icon="IconCoins"
          icon-size="xs"
          label="Give coins…"
          class="shrink-0"
          :disabled="!hasCoins(pool.coins)"
          :tooltip="`Give the coins in '${pool.label || 'Pool'}'`"
          @click="givingPoolId = pool.id"
        />
        <AppButton
          variant="ghost"
          tone="danger"
          size="icon-xs"
          :icon="IconClose"
          class="shrink-0"
          aria-label="Remove pool"
          @click="removePool(pool.id)"
        />
      </div>
      <CoinInput
        :model-value="pool.coins"
        size="caption"
        @update:model-value="(v) => updatePool(pool.id, 'coins', v ?? {})"
      />
    </div>

    <!-- Add controls -->
    <div
      class="flex flex-col gap-1.5"
      :class="totalCount ? 'border-t border-border/50 pt-2 mt-1' : 'pt-1'"
    >
      <!-- Add item -->
      <div v-if="allItems.length" class="flex items-center gap-2">
        <EntityCombobox
          v-model="selectedItemId"
          :options="allItems"
          placeholder="Add loot item…"
        />
        <AppButton
          variant="ghost"
          tone="primary"
          size="inline"
          :icon="IconAdd"
          icon-size="md"
          :disabled="!reference"
          aria-label="Add loot item"
          class="shrink-0"
          @click="addItem"
        />
      </div>
      <BasePicker v-if="needsBase" v-model="chosen" :entry-id="entryId" :bases="bases" />
      <!-- Add currency pool -->
      <AppButton
        variant="subtle"
        size="md"
        block
        :icon="IconAdd"
        label="Add currency pool"
        class="justify-start gap-2 text-body"
        @click="addPool"
      />
    </div>

    <GiveCoinsDialog
      :open="givingPool !== undefined"
      :coins="givingPool?.coins"
      :label="givingPool?.label || undefined"
      @close="givingPoolId = null"
    />
  </div>
</template>

<script setup lang="ts">
import { entryIdOf } from "@/lib/itemRef";
import { ref, computed } from "vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { IconAdd, IconClose, IconCoins, IconMinus, IconPackage } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import BasePicker from "@/components/items/BasePicker.vue";
import GiveToMenu from "@/components/items/GiveToMenu.vue";
import GiveCoinsDialog from "@/components/party/GiveCoinsDialog.vue";
import type { GiveItemDescriptor } from "@/composables/campaign/useGiveLoot";
import { useBaseChoice } from "@/composables/items/useBaseChoice";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import type { Item, ItemIndexEntry } from "@/types/item.types";
import type { RewardCurrencyPool } from "@/types/quest.types";
import { hasCoins, type Coins } from "@/lib/currency/currency";
import CoinInput from "@/components/currency/CoinInput.vue";

const itemIds = defineModel<string[]>("itemIds", { required: true });
const currencyPools = defineModel<RewardCurrencyPool[]>("currencyPools", { required: true });
const props = defineProps<{
  /** What the picker offers: respects the campaign's enabled sources. */
  allItems: ItemIndexEntry[];
  /** What the stored ids resolve against: includes library items from a source
   *  the campaign has since disabled, so a stored reference never vanishes. */
  storedItems: Item[];
}>();

const emit = defineEmits<{
  "given-item": [payload: { id: string; count: number }];
}>();

const givingPoolId = ref<string | null>(null);
const givingPool = computed(() => currencyPools.value.find((p) => p.id === givingPoolId.value));

function giveDescriptor(item: Item, qty: number): GiveItemDescriptor {
  return {
    name: item.name,
    itemRef: item.id,
    rarity: item.rarity,
    imageUrl: item.image_url,
    description: item.description,
    mundaneImageUrl: item.mundane_image_url,
    mundaneDescription: item.mundane_description,
    isContainer: item.tags?.includes("container") ?? false,
    quantity: qty,
    cap: qty,
  };
}

const itemCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const id of itemIds.value) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
});

const linkedItemGroups = computed(() => {
  const seen = new Set<string>();
  const groups: { item: Item; qty: number }[] = [];
  for (const id of itemIds.value) {
    if (seen.has(id)) continue;
    seen.add(id);
    const item = props.storedItems.find((i) => i.id === id);
    if (item) groups.push({ item, qty: itemCounts.value.get(id) ?? 1 });
  }
  return groups;
});

const totalCount = computed(() => linkedItemGroups.value.length + currencyPools.value.length);

const selectedItemId = ref("");
// An entry with bases is added on one of them (#1359): item_ids holds whole references.
const { entryId, bases, needsBase, reference, chosen } = useBaseChoice(selectedItemId, () => props.allItems);

function addItem() {
  if (reference.value === null) return;
  const added = reference.value;
  selectedItemId.value = "";
  // encounter.item_ids is text[]: an own item's uuid or a library item's text
  // id, stored as picked (with `@base` for an entry on a base). The library row is referenced, never cloned.
  itemIds.value = [...itemIds.value, added];
}

function incrementItem(id: string) {
  itemIds.value = [...itemIds.value, id];
}

function decrementItem(id: string) {
  const idx = [...itemIds.value].lastIndexOf(id);
  if (idx === -1) return;
  const next = [...itemIds.value];
  next.splice(idx, 1);
  itemIds.value = next;
}

function removeAllOfItem(id: string) {
  itemIds.value = itemIds.value.filter((i) => i !== id);
}

function addPool() {
  currencyPools.value = [
    ...currencyPools.value,
    { id: crypto.randomUUID(), label: "", coins: {} },
  ];
}

function removePool(id: string) {
  currencyPools.value = currencyPools.value.filter((p) => p.id !== id);
}

function updatePool(id: string, key: "label" | "coins", value: string | Coins) {
  currencyPools.value = currencyPools.value.map((p) => (p.id === id ? { ...p, [key]: value } : p));
}

</script>
