<template>
  <!-- One section of a details-card tab (design 13, frames 03 and 24): a titled row with its count, one open per tab. -->
  <section class="flex flex-col" :data-drawer="id">
    <AppButton
      variant="menu"
      size="sm"
      block
      class="gap-2 rounded-none border-b border-border px-0.5 py-2 text-body font-semibold"
      :aria-expanded="open"
      @click="toggle"
    >
      <component :is="open ? IconChevronDown : IconChevronRight" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span class="min-w-0 flex-1 truncate">{{ title }}</span>
      <span v-if="count !== undefined && count !== null" class="max-w-40 truncate text-caption tabular-nums text-muted-foreground">
        {{ count }}
      </span>
    </AppButton>
    <Transition v-bind="drawerTransition()">
      <!-- v-if: a shut drawer's panel reads nothing and holds nothing. -->
      <div v-if="open" class="py-2">
        <slot />
      </div>
    </Transition>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconChevronDown, IconChevronRight } from "@/lib/icons";
import { drawerTransition } from "@/lib/motion";
import { useLocationsUiStore, type PlaceTab } from "@/stores/ui/locations";

const { id, title, count = null, tab, defaultOpen = false } = defineProps<{
  id: string;
  title: string;
  count?: number | string | null;
  tab: PlaceTab;
  /** Open while the DM has not chosen a drawer on this tab. */
  defaultOpen?: boolean;
}>();

const ui = useLocationsUiStore();
const open = computed(() => {
  const chosen = ui.placeDrawerOpen[tab];
  return chosen === undefined ? defaultOpen : chosen === id;
});

function toggle(): void {
  ui.placeDrawerOpen = { ...ui.placeDrawerOpen, [tab]: open.value ? null : id };
}
</script>
