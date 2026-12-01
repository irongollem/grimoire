<template>
  <div class="rounded-lg border border-border bg-card/50 p-3 flex flex-col gap-2" data-test="comes-on">
    <h3 class="text-eyebrow font-bold text-muted-foreground">Comes on</h3>
    <p class="font-stat text-base" data-test="comes-on-line">{{ line }}</p>
    <ul class="flex flex-wrap gap-2">
      <li v-for="b in bases.items" :key="b.item">
        <button
          type="button"
          class="flex w-20 flex-col items-center gap-1 rounded-md border p-1 text-caption transition-colors"
          :class="picked === b.item ? 'border-primary text-primary' : 'border-border text-muted-foreground hover:text-foreground'"
          :aria-pressed="picked === b.item"
          data-test="comes-on-base"
          @click="picked = picked === b.item ? null : b.item"
        >
          <FocalImage v-if="b.image_url" :src="b.image_url" :alt="nameOf(b.item)" :focal-point="b.focal_point ?? null" format="square" class="h-16 w-16" />
          <span class="truncate max-w-full">{{ nameOf(b.item) }}</span>
        </button>
      </li>
    </ul>
    <p v-if="picked" class="text-caption text-muted-foreground italic">Showing it on the {{ nameOf(picked) }}.</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import type { ItemBases } from "@/types/itemRules.types";

const { bases } = defineProps<{ bases: ItemBases }>();
/** The base shown on, or null for the entry itself. */
const picked = defineModel<string | null>("picked", { required: true });

const { data: rows } = useItemsByIds(() => bases.items.map((b) => b.item));
const nameOf = (id: string) => rows.value.get(id)?.name ?? id;
const line = computed(() => bases.items.map((b) => nameOf(b.item)).join(", "));
</script>
