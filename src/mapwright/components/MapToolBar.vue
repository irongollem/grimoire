<template>
  <div class="flex flex-col gap-2">
    <div class="flex flex-wrap gap-2">
      <AppButton
        v-for="entry in TOOLS"
        :key="entry.value"
        variant="outline"
        size="md"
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
import { IconBrush, IconLock, IconLocation } from "@/lib/icons";
import type { MapTool } from "@/mapwright/lib/place/mapTool";

defineProps<{ disabled?: boolean }>();
const tool = defineModel<MapTool | null>({ required: true });

const TOOLS = [
  { value: "paint", label: "Paint", icon: IconBrush },
  { value: "lock", label: "Lock", icon: IconLock },
  { value: "places", label: "Places", icon: IconLocation },
] as const;
</script>
