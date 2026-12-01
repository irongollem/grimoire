<template>
  <div class="space-y-2">
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-heading-sm font-bold text-foreground">Entries ({{ entries.length }})</h2>
      <div class="flex items-center gap-1.5">
        <AppButton
          variant="subtle"
          size="sm"
          surface="card"
          class="px-2"
          :icon="IconAdd"
          label="Item"
          @click="emit('add', 'item')"
        />
        <AppButton
          variant="subtle"
          size="sm"
          surface="card"
          class="px-2"
          :icon="IconAdd"
          label="Currency"
          @click="emit('add', 'currency')"
        />
        <AppButton
          variant="subtle"
          size="sm"
          surface="card"
          class="px-2"
          :icon="IconAdd"
          label="Random"
          @click="emit('add', 'random')"
        />
      </div>
    </div>

    <p v-if="entriesError" class="text-caption text-destructive italic">
      {{ entriesError }}
    </p>

    <div v-if="!entries.length" class="rounded-md border border-dashed border-border px-4 py-8 text-center text-body text-muted-foreground italic">
      No entries yet. Add items, currency pools, or art objects. Each gets its own drop chance.
    </div>

    <div v-else class="flex flex-col gap-2">
      <div
        v-for="(entry, idx) in entries"
        :key="entry.id"
        class="rounded-md border border-border bg-card p-2 flex flex-col gap-1.5"
      >
        <!-- ── Item entry ───────────────────────────────────────── -->
        <template v-if="(entry.type ?? 'item') === 'item'">
          <div class="grid grid-cols-[1fr_5.625rem_7.5rem_auto] gap-2 items-center">
            <EntityCombobox
              :model-value="entryIdOf(entry.item_id ?? '')"
              :options="itemOptions"
              placeholder="Pick an item from the Vault…"
              @update:model-value="onPickItem(entry, $event)"
            />
            <div class="flex items-center gap-1">
              <AppInput
                v-model.number="entry.drop_chance"
                type="number" min="1" max="100"
                tone="filled"
                size="body-xs"
                align="right"
                class="w-14"
              />
              <span class="text-caption text-muted-foreground">%</span>
            </div>
            <AppInput
              :model-value="entry.dice ?? ''"
              tone="filled"
              size="body-xs"
              placeholder="2d4 or 3"
              @update:model-value="(v) => onQuantityInput(entry, String(v ?? ''))"
            />
            <AppButton variant="ghost" tone="danger" size="icon-xs" :icon="IconDelete" @click="emit('remove', idx)" />
          </div>
          <!-- An entry with bases drops on the one named here, or on a random one (#1359) -->
          <BasePicker
            v-if="basesOf(entry)"
            :model-value="entry.item_id ?? ''"
            :entry-id="entryIdOf(entry.item_id ?? '')"
            :bases="basesOf(entry)"
            any-option
            legend="On which base? Any base rolls one at random"
            @update:model-value="(v) => (entry.item_id = v)"
          />
        </template>

        <!-- ── Currency entry ───────────────────────────────────── -->
        <template v-else-if="entry.type === 'currency'">
          <div class="grid grid-cols-[1fr_5.625rem_auto] gap-2 items-center">
            <AppInput
              :model-value="entry.currency_label ?? ''"
              tone="filled"
              size="body"
              placeholder="Label (e.g. Belt pouch)"
              @update:model-value="(v) => { entry.currency_label = typeof v === 'number' ? String(v) : v; }"
            />
            <div class="flex items-center gap-1">
              <AppInput
                v-model.number="entry.drop_chance"
                type="number" min="1" max="100"
                tone="filled"
                size="body-xs"
                align="right"
                class="w-14"
              />
              <span class="text-caption text-muted-foreground">%</span>
            </div>
            <AppButton variant="ghost" tone="danger" size="icon-xs" :icon="IconDelete" @click="emit('remove', idx)" />
          </div>
          <!-- Coin amounts -->
          <CoinInput
            :model-value="entry.coins ?? {}"
            size="body-xs"
            @update:model-value="(v) => (entry.coins = v)"
          />
        </template>

        <!-- ── Random-pick entry ───────────────────────────────── -->
        <template v-else-if="entry.type === 'random'">
          <div class="grid grid-cols-[1fr_5.625rem_7.5rem_auto] gap-2 items-center">
            <!-- Rarity + type filter -->
            <div class="flex gap-1.5">
              <AppSelect
                :model-value="entry.rarity ?? ''"
                tone="filled"
                size="sm"
                class="flex-1 min-w-0"
                @update:model-value="(v) => { entry.rarity = v; }"
              >
                <option value="">Rarity</option>
                <option v-for="r in ITEM_RARITIES" :key="r" :value="r">{{ ITEM_RARITY_LABELS[r] }}</option>
              </AppSelect>
              <AppSelect
                :model-value="entry.item_type_filter ?? null"
                tone="filled"
                size="sm"
                class="flex-1 min-w-0"
                @update:model-value="(v) => { entry.item_type_filter = v; }"
              >
                <option :value="null">any type</option>
                <option v-for="t in ITEM_TYPES" :key="t" :value="t">{{ ITEM_TYPE_LABELS[t] }}</option>
              </AppSelect>
            </div>
            <!-- Drop chance -->
            <div class="flex items-center gap-1">
              <AppInput
                v-model.number="entry.drop_chance"
                type="number" min="1" max="100"
                tone="filled"
                size="body-xs"
                align="right"
                class="w-14"
              />
              <span class="text-caption text-muted-foreground">%</span>
            </div>
            <!-- Qty -->
            <AppInput
              :model-value="entry.dice ?? ''"
              tone="filled"
              size="body-xs"
              placeholder="2d4 or 1"
              @update:model-value="(v) => onQuantityInput(entry, String(v ?? ''))"
            />
            <AppButton variant="ghost" tone="danger" size="icon-xs" :icon="IconDelete" @click="emit('remove', idx)" />
          </div>
          <!-- Pool size hint — amber when empty, since the entry can only ever under-deliver -->
          <p
            class="text-caption-sm italic"
            :class="(randomPoolSizes.get(entry.id) ?? 0) === 0 ? 'text-ink-caution' : 'text-muted-foreground'"
          >
            {{ randomPoolSizes.get(entry.id) ?? 0 }} matching item{{ randomPoolSizes.get(entry.id) === 1 ? '' : 's' }} in vault{{ (randomPoolSizes.get(entry.id) ?? 0) === 0 ? '; this entry will drop nothing' : '' }}
          </p>
        </template>

        <!-- ── Notes row (all types) ────────────────────────────── -->
        <textarea
          v-if="entry.notes !== null && entry.notes !== undefined"
          v-model="entry.notes"
          rows="1"
          placeholder="Notes (optional)"
          class="w-full bg-muted border border-border rounded px-2 py-1 text-caption text-muted-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-y"
        />
        <AppButton
          v-else
          variant="ghost"
          size="inline-caption"
          class="italic"
          label="+ add note"
          @click="entry.notes = ''"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { IconAdd, IconDelete } from '@/lib/icons';
import {
  ITEM_TYPES,
  ITEM_TYPE_LABELS,
  ITEM_RARITIES,
  ITEM_RARITY_LABELS,
} from '@/types/item.types';
import type { LootEntry, LootEntryType } from '@/types/lootTable.types';
import BasePicker from '@/components/items/BasePicker.vue';
import { useItemIndex } from '@/composables/items/useItemIndex';
import { entryIdOf } from '@/lib/itemRef';
import CoinInput from '@/components/currency/CoinInput.vue';
import AppButton from '@/components/common/controls/AppButton.vue';
import AppInput from '@/components/common/controls/AppInput.vue';
import AppSelect from '@/components/common/controls/AppSelect.vue';
import EntityCombobox from '@/components/common/controls/EntityCombobox.vue';

const { entries, itemOptions, entriesError, randomPoolSizes } = defineProps<{
  entries: LootEntry[];
  itemOptions: { id: string; name: string; match_text?: string }[];
  entriesError: string | null;
  randomPoolSizes: Map<string, number>;
}>();

const { data: index } = useItemIndex();
const basesOf = (entry: LootEntry) => {
  const found = index.value?.find((i) => i.id === entryIdOf(entry.item_id ?? ''))?.bases;
  return found === undefined || found === null || found.items.length === 0 ? null : found;
};

/** The picked id goes into `entry.item_id` as-is: a vault uuid or a library
 *  text id, both of which the loot readers resolve. Nothing is cloned. */
function onPickItem(entry: LootEntry, itemId: string) {
  // A new pick starts on any base; the base step below names one (#1359).
  entry.item_id = itemId;
}

const emit = defineEmits<{
  add: [type: LootEntryType];
  remove: [idx: number];
}>();

function onQuantityInput(entry: LootEntry, raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) {
    entry.dice = null;
    return;
  }
  const n = Number(trimmed);
  if (Number.isInteger(n) && n >= 0 && /^\d+$/.test(trimmed)) {
    entry.fixed_qty = n;
    entry.dice = null;
  } else {
    entry.dice = trimmed;
  }
}
</script>
