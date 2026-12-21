<template>
  <!--
    The tools of the map on screen, bottom centre of the free map (#1460, frames 01, 02, 06, 07 and 09). The table
    says which apply. On a narrow free map everything but zoom waits behind "…", and opens above it.
  -->
  <div data-slip class="flex max-w-full flex-wrap items-center justify-center gap-1.5 bg-card p-2" role="toolbar" aria-label="Map tools">
    <div v-if="hasTools" v-show="!compact || moreOpen" class="flex flex-wrap items-center justify-center gap-1.5" :class="compact ? 'w-full' : ''" data-testid="bar-tools">
      <AppButton v-if="editMap" variant="primary" size="sm" :icon="IconEdit" label="Edit map" @click="emit('editMap')" />
      <AppButton v-if="explore" variant="subtle" size="sm" :icon="IconPlay" label="Explore" tooltip="Explore this site at the table" @click="emit('explore')" />
      <AppButton v-if="measure" variant="subtle" size="sm" :icon="IconRuler" label="Measure" :active="tool === 'measure'" tooltip="Measure a route" @click="toggle('measure')" />
      <AppButton v-if="grid" variant="subtle" size="icon-sm" :icon="IconHash" :active="tool === 'grid'" tooltip="Line up the grid" @click="toggle('grid')" />
      <AppButton v-if="pins" variant="subtle" size="sm" :icon="IconPin" label="Pins" :active="tool === 'pins'" tooltip="Place pins" @click="toggle('pins')" />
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
    <AppButton variant="subtle" size="icon-sm" :icon="IconMinus" tooltip="Zoom out" @click="emit('zoom', 1 / 1.5)" />
    <AppButton variant="subtle" size="icon-sm" :icon="IconAdd" tooltip="Zoom in" @click="emit('zoom', 1.5)" />
    <AppButton variant="subtle" size="icon-sm" :icon="IconMaximize" tooltip="Fit the map" @click="emit('fit')" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import MenuPopover from "@/components/common/overlays/MenuPopover.vue";
import AtlasMapMenu from "@/components/locations/atlas/AtlasMapMenu.vue";
import { IconAdd, IconChevronDown, IconEdit, IconHash, IconLayers, IconMap, IconMaximize, IconMinus, IconMore, IconPin, IconPlay, IconRuler } from "@/lib/icons";
import type { MapTool } from "@/lib/locations/mapTool";
import type { Location } from "@/types/location.types";

const {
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
const hasTools = computed(() => editMap || explore || measure || grid || pins || !!menuFor || show || !!levelLabel || noOwnMap);
</script>
