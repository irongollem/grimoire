<template>
  <!-- No box of its own, so the buttons stick to the panel's scroller while the tool's own controls scroll past. -->
  <div class="contents">
    <div class="sticky -top-4 z-10 flex shrink-0 flex-wrap gap-1 border-b border-border bg-card py-3 lg:-top-6">
      <AppButton
        v-for="entry in TOOLS"
        :key="entry.value"
        variant="outline"
        size="sm"
        class="min-h-11 flex-auto flex-col justify-center gap-0.5 py-1"
        :icon="entry.icon"
        :label="entry.label"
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
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconBrush, IconDraw, IconLock, IconLocation } from "@/lib/icons";
import type { MapTool } from "@/mapwright/lib/place/mapTool";

defineProps<{ disabled?: boolean }>();
const tool = defineModel<MapTool | null>({ required: true });

const TOOLS = [
  { value: "paint", label: "Paint", icon: IconBrush },
  { value: "lock", label: "Lock", icon: IconLock },
  { value: "places", label: "Places", icon: IconLocation },
  { value: "draw", label: "Draw", icon: IconDraw },
] as const;
</script>
