<template>
  <LookupShell
    :kind-line="kindLine"
    :title="item?.name ?? subject.name ?? LOOKUP_KIND_LABELS.item"
    :to="lookupPageRoute(subject)"
    :loading="!item && isPending && !error"
    :missing="item ? null : error ? 'This item could not be loaded.' : 'This item could not be found.'"
    @back="emit('back')"
    @navigate="emit('navigate')"
  >
    <ItemSheet v-if="item" :item="item" reader />
  </LookupShell>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from "vue";
import LookupShell from "@/components/lookup/LookupShell.vue";
import { lookupSheetLoading } from "@/components/lookup/lookupSheetLoading";
import { useResolvedItem } from "@/composables/items/useItems";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { entryIdOf } from "@/lib/itemRef";
import { LOOKUP_KIND_LABELS, lookupPageRoute, type LookupSubject } from "@/lib/search/lookupSubject";
import { ITEM_RARITY_LABELS, ITEM_TYPE_LABELS } from "@/types/item.types";

const ItemSheet = defineAsyncComponent({ loader: () => import("@/components/items/ItemSheet.vue"), loadingComponent: lookupSheetLoading });

const { subject } = defineProps<{ subject: Extract<LookupSubject, { id: string }> }>();
const emit = defineEmits<{ back: []; navigate: [] }>();

const { data, isPending, error } = useResolvedItem(computed(() => entryIdOf(subject.id)));
const item = computed(() => data.value?.item ?? null);
const { labelFor } = useSourceTitles();

const kindLine = computed(() => {
  const i = item.value;
  if (!i) return LOOKUP_KIND_LABELS.item;
  return [LOOKUP_KIND_LABELS.item, ITEM_TYPE_LABELS[i.item_type], ITEM_RARITY_LABELS[i.rarity], labelFor(i.source_document_key ?? i.source, i.source_title)]
    .filter(Boolean)
    .join(" · ");
});
</script>
