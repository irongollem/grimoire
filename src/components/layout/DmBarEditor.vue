<template>
  <MobileSheet :open="open" title="Edit bar" show-until="sidenav" @update:open="emit('update:open', $event)">
    <SegmentedControl v-model="mode" :options="MODES" block class="mb-3" />
    <ReorderList ref="list" :items="rows" :badge-count="barSize" badge-label="bar" @reorder="save(mode, $event)">
      <template #trailing="{ item, badged }">
        <AppButton
          v-if="!badged"
          variant="subtle"
          size="xs"
          label="To bar"
          :aria-label="`Move ${item.label} to the bar`"
          @click="toBar(item.id)"
        />
      </template>
    </ReorderList>
    <template #footer>
      <AppButton variant="subtle" size="md" block label="Reset to default" @click="reset(mode)" />
    </template>
  </MobileSheet>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ReorderList from "@/components/common/controls/ReorderList.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import MobileSheet from "@/components/common/overlays/MobileSheet.vue";
import { useDmBarPrefs } from "@/composables/nav/useDmBarPrefs";
import type { DmMode } from "@/lib/nav";
import { useAppUiStore } from "@/stores/ui/app";

const { open = false } = defineProps<{ open?: boolean }>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const MODES: { value: DmMode; label: string }[] = [
  { value: "prep", label: "Prep" },
  { value: "play", label: "At the table" },
];

const appUi = useAppUiStore();
const { barSize, barItems, save, reset } = useDmBarPrefs();

const mode = ref<DmMode>("prep");
// Each opening starts on the bar the DM is looking at.
watch(
  () => open,
  (isOpen) => {
    if (isOpen) mode.value = appUi.dmMode === "play" ? "play" : "prep";
  },
  { immediate: true },
);

// A row's id is its route, which is also what gets saved.
const rows = computed(() => barItems(mode.value).map((item) => ({ id: item.to, label: item.label, icon: item.icon })));

const list = useTemplateRef("list");

/** Takes the last bar slot, pushing what was there off the bar. Also the way in without a pointer. */
function toBar(route: string): void {
  const routes = rows.value.map((row) => row.id).filter((id) => id !== route);
  routes.splice(barSize.value - 1, 0, route);
  save(mode.value, routes);
  // The button pressed is gone with the move; focus follows the row.
  void list.value?.focusHandle(route);
}
</script>
