<template>
  <fieldset v-if="bases" class="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0" data-testid="base-picker">
    <legend class="mb-1 p-0 text-label text-muted-foreground">{{ legend }}</legend>
    <ul class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-1.5 p-0">
      <li v-if="anyOption">
        <label :class="rowClass(entryId)">
          <input v-model="picked" type="radio" class="sr-only" :name="group" :value="entryId" data-testid="base-any" />
          <span class="text-body">Any base</span>
        </label>
      </li>
      <li v-for="b in bases.items" :key="b.item">
        <label :class="rowClass(itemRefOn(entryId, b.item))">
          <input
            v-model="picked"
            type="radio"
            class="sr-only"
            :name="group"
            :value="itemRefOn(entryId, b.item)"
            data-testid="base-option"
          />
          <span class="size-9 shrink-0 overflow-hidden rounded bg-muted">
            <FocalImage
              v-if="pictureOf(b)"
              :src="pictureOf(b)"
              :alt="nameOf(b)"
              format="square"
              :focal-point="b.focal_point"
            />
          </span>
          <span class="min-w-0 truncate text-body">{{ nameOf(b) }}</span>
        </label>
      </li>
    </ul>
  </fieldset>
</template>

<script setup lang="ts">
/**
 * The second step of picking an item (#1359): an entry that comes on bases ("Flame Tongue") is chosen together with one of them,
 * shown as a list of pictures. One radio group, so arrow keys move through it. The model is the whole reference
 * (`entry@base`), "" while nothing is chosen. Shows nothing for an entry without bases. `anyOption` adds "Any base", whose
 * value is the bare entry id, for a recipe ingredient.
 */
import { computed, useId } from "vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import { itemRefOn } from "@/lib/itemRef";
import type { ItemBase, ItemBases } from "@/types/itemRules.types";

const {
  entryId,
  bases,
  anyOption = false,
  legend = "Choose what it is made of",
} = defineProps<{
  entryId: string;
  bases: ItemBases | null | undefined;
  anyOption?: boolean;
  legend?: string;
}>();

const picked = defineModel<string>({ required: true });
const group = `base-${useId()}`;

const { data: rows } = useItemsByIds(() => (bases?.items ?? []).map((b) => b.item));
const nameOf = (b: ItemBase): string => rows.value.get(b.item)?.name ?? "…";
// The entry's picture of that base, else the base's own.
const pictureOf = (b: ItemBase): string | undefined => {
  if (b.image_url !== undefined) return b.image_url;
  const own = rows.value.get(b.item)?.image_url;
  return own === null || own === undefined ? undefined : own;
};
const cardClass = computed(
  () =>
    "flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 transition-colors focus-within:ring-2 focus-within:ring-ring",
);
const rowClass = (value: string) =>
  [cardClass.value, picked.value === value ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-muted/60"];
</script>
