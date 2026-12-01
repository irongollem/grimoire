<template>
  <div class="rounded-lg border border-border bg-card/50 p-4 flex flex-col gap-3">
    <h3 class="text-label-lg font-bold text-muted-foreground uppercase">
      Comes on
      <span class="normal-case font-fell font-normal text-muted-foreground/60">(one entry, many bases: the base gives the weight, damage and armor)</span>
    </h3>

    <ul v-if="listed.length" class="flex flex-col gap-3" data-test="bases-list">
      <li v-for="b in listed" :key="b.item" class="flex items-start gap-3 rounded-md border border-border/60 p-2" data-test="base-row">
        <ImageUpload
          class="w-24 shrink-0"
          bucket="item-images"
          aspect="square"
          show-focal-point
          placeholder="Picture"
          :model-value="b.image_url ?? null"
          :focal-point="b.focal_point ?? null"
          @update:model-value="setPicture(b.item, $event, b.focal_point ?? null)"
          @update:focal-point="setPicture(b.item, b.image_url ?? null, $event)"
        />
        <span class="flex-1 text-body text-foreground">{{ nameOf(b.item) }}</span>
        <AppButton variant="ghost" tone="danger" size="inline-xs" :icon="IconClose" label="Remove" data-test="remove-base" @click="remove(b.item)" />
      </li>
    </ul>
    <p v-else class="text-caption text-muted-foreground italic">No bases: this {{ itemType }} carries its own stats.</p>

    <EntityCombobox v-model="picked" :options="pickable" placeholder="Add a base…" />

    <div class="flex flex-wrap gap-2">
      <AppButton
        v-for="q in quicks"
        :key="q.key"
        variant="subtle"
        size="sm"
        :label="q.label"
        :disabled="rowsLoading"
        data-test="quick-add"
        @click="quickAdd(q)"
      />
    </div>

    <label v-if="bases" class="flex flex-col gap-1">
      <span class="text-eyebrow text-muted-foreground">Name on a base</span>
      <AppInput :model-value="bases.name ?? ''" placeholder="{base} of Wounding" tone="muted" size="body" data-test="base-name" @update:model-value="setName($event)" />
      <span class="text-caption text-muted-foreground/60 italic">{{ preview }}</span>
    </label>
    <p v-for="e in errors" :key="e" class="text-caption text-destructive">{{ e }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import ImageUpload from "@/components/common/media/ImageUpload.vue";
import { IconClose } from "@/lib/icons";
import { useItemIndex } from "@/composables/items/useItemIndex";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import { addBases, baseCandidates, namePreview, quickAddsFor, removeBase, setBasePicture, setBasesName, type QuickAdd } from "@/components/items/itemBasesDraft";
import type { ItemType } from "@/types/item.types";
import type { ItemBases } from "@/types/itemRules.types";

const { itemType, entryName, errors = [] } = defineProps<{ itemType: ItemType; entryName: string; errors?: string[] }>();
const bases = defineModel<ItemBases | null>("bases", { required: true });

const { data: index } = useItemIndex();
const candidates = computed(() => baseCandidates(index.value ?? [], itemType));
const listed = computed(() => bases.value?.items ?? []);
const pickable = computed(() => candidates.value.filter((c) => !listed.value.some((b) => b.item === c.id)));
const nameOf = (id: string) => index.value?.find((e) => e.id === id)?.name ?? id;

// Quick adds are computed from the base rows themselves, read once the block shows; never stored as a category.
const { data: rows, isLoading: rowsLoading } = useItemsByIds(() => candidates.value.map((c) => c.id));
const quicks = computed(() => quickAddsFor(itemType));

const picked = ref("");
watch(picked, (id) => {
  if (id === "") return;
  bases.value = addBases(bases.value, [{ id }]);
  picked.value = "";
});

function quickAdd(q: QuickAdd) {
  bases.value = addBases(bases.value, [...rows.value.values()].filter((r) => q.matches(r)));
}
function remove(id: string) {
  if (bases.value) bases.value = removeBase(bases.value, id);
}
function setPicture(id: string, url: string | null, focal: { x: number; y: number } | null) {
  if (bases.value) bases.value = setBasePicture(bases.value, id, url, focal);
}
function setName(name: string) {
  if (bases.value) bases.value = setBasesName(bases.value, name);
}

const preview = computed(() => {
  const first = listed.value[0];
  return first === undefined ? "" : `Reads as: ${namePreview(entryName, bases.value?.name, nameOf(first.item))}`;
});
</script>
