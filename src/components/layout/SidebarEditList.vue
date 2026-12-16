<!-- One group while the sidebar is edited: drag to reorder, Hide or Show each page. -->
<template>
  <ReorderList :items="rows" compact class="pt-1" @reorder="setOrder(groupId, $event)">
    <template #trailing="{ item }">
      <AppButton
        variant="ghost"
        size="inline"
        class="shrink-0 text-caption text-primary underline pointer-coarse:min-h-11"
        :label="item.dimmed ? 'Show' : 'Hide'"
        :aria-label="`${item.dimmed ? 'Show' : 'Hide'} ${item.label}`"
        @click="toggleHidden(item.id)"
      />
    </template>
  </ReorderList>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ReorderList from "@/components/common/controls/ReorderList.vue";
import { useDmNavPrefs } from "@/composables/nav/useDmNavPrefs";
import type { NavGroupId } from "@/lib/nav";

const { groupId } = defineProps<{ groupId: NavGroupId }>();

const { editGroups, setOrder, toggleHidden } = useDmNavPrefs();

// A row's id is its route, which is also what gets saved.
const rows = computed(() =>
  (editGroups.value.find((group) => group.id === groupId)?.items ?? []).map((item) => ({
    id: item.to,
    label: item.label,
    sub: item.plain,
    icon: item.icon,
    dimmed: item.hidden,
  })),
);
</script>
