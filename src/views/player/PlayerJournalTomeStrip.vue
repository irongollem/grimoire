<template>
  <!-- Tome tabs — one per document item currently in the party's
       inventory. TabBar's fixed label/count/badge markup has no slot for
       the EntityNewDot each tome needs, and TabBar itself is outside this
       story's editable files, so these render as a second row of pill
       AppButtons (the same recipe PlayerJournalMyTab's category filter
       uses) rather than forking TabBar's underline markup by hand. -->
  <div class="flex flex-wrap items-center gap-1.5">
    <AppButton
      v-for="tome in tomeTabs"
      :key="tome.id"
      variant="subtle"
      shape="pill"
      size="xs"
      :active="activeTab === tome.id"
      :icon="IconFeather"
      icon-size="xs"
      @click="emit('update:activeTab', tome.id)"
    >
      <span class="inline-flex items-center gap-1.5">
        {{ tome.label }}
        <EntityNewDot :is-new="isTomeUnread(tome.id)" size="sm" />
      </span>
    </AppButton>
  </div>
</template>

<script setup lang="ts">
import { IconFeather } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import EntityNewDot from "@/components/common/entity/EntityNewDot.vue";
import { useReadItems } from "@/composables/player/useReadItems";
import type { Item } from "@/types/item.types";

defineProps<{
  tomeTabs: { id: string; label: string; item: Item }[];
  activeTab: string;
}>();

const emit = defineEmits<{
  (e: "update:activeTab", id: string): void;
}>();

// A tome is new until it is first opened (PlayerJournalTomeTab marks it).
const { isNew: isTomeUnread } = useReadItems("item_document");
</script>
