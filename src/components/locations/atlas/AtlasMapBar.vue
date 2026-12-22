<template>
  <!--
    The tools of the map on screen, bottom centre of the free map (#1460, frames 01, 02, 06, 07 and 09). The table
    says which apply. On a narrow free map everything but zoom waits behind "…", and opens above it.
    On a phone (frame 28) the bar is only what a site's plan needs, one row above the sheet: Edit map, Explore, the
    level and Show. The tools of any other map are behind the "…" at the top (`AtlasMapMore`), and zoom is the
    screen's own edge, so neither is drawn here.
  -->
  <div
    v-if="!phone || hasPhoneRow"
    data-slip
    class="flex max-w-full flex-wrap items-center justify-center gap-1.5 bg-card p-2"
    role="toolbar"
    aria-label="Map tools"
  >
    <div v-if="phone" class="flex items-center justify-center gap-1.5" data-testid="bar-phone-row">
      <AppButton v-if="editMap" variant="primary" size="sm" :icon="IconEdit" label="Edit map" @click="emit('editMap')" />
      <AppButton v-if="explore" variant="subtle" size="sm" :icon="IconPlay" label="Explore" tooltip="Explore this site at the table" @click="emit('explore')" />
      <AppButton v-if="levelLabel" variant="subtle" size="sm" :icon="IconChevronDown" :label="levelLabel" :active="levelsOpen" :aria-expanded="levelsOpen" @click="emit('toggleLevels')" />
      <MenuPopover v-if="show" label="Show on the map">
        <template #trigger="{ toggle: toggleShow, open }">
          <AppButton variant="subtle" size="icon-sm" :icon="IconLayers" tooltip="Show on the map" :active="open" :aria-expanded="open" @click="toggleShow" />
        </template>
        <template #default><div class="flex flex-col gap-2 px-3 py-2"><slot name="show" /></div></template>
      </MenuPopover>
    </div>

    <template v-else>
      <div v-if="hasTools" v-show="!compact || moreOpen" class="flex flex-wrap items-center justify-center gap-1.5" :class="compact ? 'w-full' : ''" data-testid="bar-tools">
        <AppButton v-if="editMap" variant="primary" size="sm" :icon="IconEdit" label="Edit map" @click="emit('editMap')" />
        <AppButton v-if="explore" variant="subtle" size="sm" :icon="IconPlay" label="Explore" tooltip="Explore this site at the table" @click="emit('explore')" />
        <AppButton
          v-for="def in tools"
          :key="def.id"
          variant="subtle"
          :size="def.barLabel ? 'sm' : 'icon-sm'"
          :icon="def.icon"
          :label="def.barLabel ?? undefined"
          :active="tool === def.id"
          :tooltip="def.tooltip"
          @click="toggle(def.id)"
        />
        <AtlasMapMenu v-if="menuFor" :location="menuFor" :window-on="windowOn" @move-window="emit('moveWindow')" />
        <MenuPopover v-if="show" label="Show on the map">
          <template #trigger="{ toggle: toggleShow, open }">
            <AppButton variant="subtle" size="sm" :icon="IconLayers" label="Show" :active="open" :aria-expanded="open" @click="toggleShow" />
          </template>
          <template #default><div class="flex flex-col gap-2 px-3 py-2"><slot name="show" /></div></template>
        </MenuPopover>
        <AppButton v-if="levelLabel" variant="subtle" size="sm" :icon="IconChevronDown" :label="levelLabel" :active="levelsOpen" :aria-expanded="levelsOpen" @click="emit('toggleLevels')" />
        <AppButton v-if="noOwnMap" variant="subtle" size="sm" :icon="IconMap" label="No own map" @click="emit('reopenOffer')" />
      </div>

      <AppButton v-if="compact && hasTools" variant="subtle" size="icon-sm" :icon="IconMore" :active="moreOpen" tooltip="Map tools" :aria-expanded="moreOpen" @click="moreOpen = !moreOpen" />
      <AtlasZoomButtons @zoom="emit('zoom', $event)" @fit="emit('fit')" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import MenuPopover from "@/components/common/overlays/MenuPopover.vue";
import AtlasZoomButtons from "@/components/locations/atlas/AtlasZoomButtons.vue";
import { IconChevronDown, IconEdit, IconLayers, IconMap, IconMore, IconPlay } from "@/lib/icons";
import type { MapTool } from "@/lib/locations/mapTool";
import { mapToolsFor } from "@/lib/locations/mapTools";
import type { Location } from "@/types/location.types";

// The image menu is the DM's editor: a player's bar never renders it, so it must not carry it either.
const AtlasMapMenu = defineAsyncComponent(() => import("@/components/locations/atlas/AtlasMapMenu.vue"));

const {
  phone = false,
  compact = false,
  editMap = false,
  explore = false,
  measure = false,
  grid = false,
  pins = false,
  menuFor = null,
  windowOn = null,
  show = false,
  levelLabel = null,
  levelsOpen = false,
  noOwnMap = false,
} = defineProps<{
  /** The phone's one row (frame 28): a site plan's own buttons only. */
  phone?: boolean;
  /** The free map is too narrow for the whole row. */
  compact?: boolean;
  editMap?: boolean;
  explore?: boolean;
  measure?: boolean;
  grid?: boolean;
  pins?: boolean;
  /** The place the "Map" menu writes to; null where there is no menu. */
  menuFor?: Location | null;
  windowOn?: { name: string } | null;
  show?: boolean;
  /** "Level 1 of 2" on a site with floors. */
  levelLabel?: string | null;
  levelsOpen?: boolean;
  /** The "no map of its own" offer was put away; this brings it back. */
  noOwnMap?: boolean;
}>();

const emit = defineEmits<{
  editMap: [];
  explore: [];
  toggleLevels: [];
  reopenOffer: [];
  moveWindow: [];
  zoom: [factor: number];
  fit: [];
}>();

const tool = defineModel<MapTool | null>("tool", { default: null });
function toggle(next: MapTool): void {
  tool.value = tool.value === next ? null : next;
}

const moreOpen = ref(false);
const tools = computed(() => mapToolsFor({ measure, grid, pins }));
const hasTools = computed(() => editMap || explore || tools.value.length > 0 || !!menuFor || show || !!levelLabel || noOwnMap);
const hasPhoneRow = computed(() => editMap || explore || show || !!levelLabel);
</script>
