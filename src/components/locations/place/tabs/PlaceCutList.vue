<template>
  <!-- A long drawer: filtered in place and cut at five with "Show all" (design 13, frame 03). -->
  <div class="flex flex-col">
    <div v-if="total > CUT_AT || $slots.tools" class="mb-1 flex items-center gap-1.5">
      <template v-if="total > CUT_AT">
        <AppInput v-model="filter" type="search" :placeholder="`Filter these ${total}`" :aria-label="`Filter these ${total}`" />
        <AppButton v-if="filter" variant="ghost" size="inline-xs" label="Clear" @click="filter = ''" />
      </template>
      <!-- Beside the filter (#1460, frame 03): the Here tab's "N not on the map". -->
      <slot name="tools" />
    </div>
    <slot :shown="shown" />
    <p v-if="!matchCount" class="py-1.5 text-caption italic text-muted-foreground">Nothing matches.</p>
    <AppButton
      v-if="matchCount > CUT_AT"
      variant="link"
      size="inline-xs"
      class="self-start py-1.5"
      :label="showAll ? 'Show less' : `Show all ${matchCount}`"
      @click="showAll = !showAll"
    />
  </div>
</template>

<script setup lang="ts" generic="T">
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { CUT_AT, useCutList } from "@/composables/locations/useCutList";

const { items, cutKey, match } = defineProps<{
  items: readonly T[];
  cutKey: string;
  match: (item: T, needle: string) => boolean;
}>();

defineSlots<{ default(props: { shown: readonly T[] }): unknown; tools?(): unknown }>();

const { shown, total, matchCount, filter, showAll } = useCutList(
  () => items,
  () => cutKey,
  (item, needle) => match(item, needle),
);
</script>
