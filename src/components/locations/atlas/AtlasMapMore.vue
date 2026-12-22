<template>
  <!--
    The phone's "…" (#1460, frame 30, "the map tools behind the dots"): a torn-paper list of the tools of the map on
    screen, from the same list as the desk's bar, then "Map image", which turns the list over to the image menu.
    Nothing of this is drawn where the map has no tool at all.
  -->
  <MenuPopover v-if="hasAny" label="Map tools" align="end" @open="page = 'tools'">
    <template #trigger="{ toggle, open }">
      <AppButton variant="subtle" size="icon-sm" class="size-11" :icon="IconMore" tooltip="Map tools" :active="open" aria-haspopup="menu" :aria-expanded="open" @click="toggle" />
    </template>
    <template #default="{ close }">
      <template v-if="page === 'tools'">
        <AppButton
          v-for="def in tools"
          :key="def.id"
          variant="menu"
          size="md"
          block
          class="rounded-none"
          :icon="def.icon"
          :label="def.menuLabel"
          :active="tool === def.id"
          role="menuitem"
          @click="pick(def.id, close)"
        />
        <AppButton v-if="menuFor" variant="menu" size="md" block class="rounded-none" :icon="IconImage" label="Map image" aria-haspopup="menu" role="menuitem" @click="page = 'image'" />
        <AppButton v-if="noOwnMap" variant="menu" size="md" block class="rounded-none" :icon="IconMap" label="No own map" role="menuitem" @click="reopen(close)" />
      </template>
      <template v-else-if="menuFor">
        <AppButton variant="menu" size="md" block class="rounded-none" :icon="IconChevronLeft" label="Map tools" role="menuitem" @click="page = 'tools'" />
        <AtlasMapMenu inline :location="menuFor" :window-on="windowOn" @move-window="emit('moveWindow')" @done="close(false)" />
      </template>
    </template>
  </MenuPopover>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import MenuPopover from "@/components/common/overlays/MenuPopover.vue";
import { IconChevronLeft, IconImage, IconMap, IconMore } from "@/lib/icons";
import type { MapTool } from "@/lib/locations/mapTool";
import type { MapToolDef } from "@/lib/locations/mapTools";
import type { Location } from "@/types/location.types";

// The image menu is the DM's editor: a player's bar never renders it, so it must not carry it either.
const AtlasMapMenu = defineAsyncComponent(() => import("@/components/locations/atlas/AtlasMapMenu.vue"));

const { tools, menuFor = null, windowOn = null, noOwnMap = false } = defineProps<{
  /** The tools of the map on screen: `mapToolsFor`, the same list the desk's bar draws. */
  tools: readonly MapToolDef[];
  /** The place the "Map image" page writes to; null where the map has no image menu. */
  menuFor?: Location | null;
  windowOn?: { name: string } | null;
  /** The "no map of its own" offer was put away; this brings it back. */
  noOwnMap?: boolean;
}>();

const emit = defineEmits<{ moveWindow: []; reopenOffer: [] }>();
const tool = defineModel<MapTool | null>("tool", { default: null });

const page = ref<"tools" | "image">("tools");
const hasAny = computed(() => tools.length > 0 || !!menuFor || noOwnMap);

function pick(id: MapTool, close: (refocus: boolean) => void): void {
  tool.value = tool.value === id ? null : id;
  close(false);
}
function reopen(close: (refocus: boolean) => void): void {
  emit("reopenOffer");
  close(false);
}
</script>
