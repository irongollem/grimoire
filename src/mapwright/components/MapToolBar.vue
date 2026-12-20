<template>
  <!-- No box of its own, so the buttons stick to the panel's scroller while the tool's own controls scroll past. -->
  <div class="contents">
    <div class="sticky -top-4 z-10 flex shrink-0 gap-1 border-b border-border bg-card py-3 lg:-top-6">
      <AppButton
        v-for="entry in offered"
        :key="entry.value"
        variant="outline"
        size="tile"
        class="min-w-0 flex-1"
        :icon="entry.icon"
        :label="entry.label"
        :aria-label="'name' in entry ? entry.name : undefined"
        :tooltip="'name' in entry ? entry.name : undefined"
        :active="tool === entry.value"
        :aria-pressed="tool === entry.value"
        :disabled="disabled"
        @click="tool = tool === entry.value ? null : entry.value"
      />
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
/** Which mark the DM is making on the rolled map (#1456); one tool at a time, or none. */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconBrush, IconDraw, IconLock, IconLocation, IconScissors } from "@/lib/icons";
import type { MapTool } from "@/mapwright/lib/place/mapTool";

const { disabled = false, tools } = defineProps<{
  disabled?: boolean;
  /** The tools this maker has; every tool when not said. */
  tools?: readonly MapTool[];
}>();
const tool = defineModel<MapTool | null>({ required: true });

const TOOLS = [
  { value: "paint", label: "Paint", icon: IconBrush },
  { value: "lock", label: "Lock", icon: IconLock },
  { value: "places", label: "Places", icon: IconLocation },
  { value: "draw", label: "Draw", icon: IconDraw },
  // Five tiles share 300px on a 360px phone, too little for "Battle map".
  { value: "cut", label: "Cut", name: "Battle map", icon: IconScissors },
] as const;

const offered = computed(() => (tools ? TOOLS.filter((entry) => tools.includes(entry.value)) : TOOLS));
</script>
