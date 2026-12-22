<template>
  <!-- A way out lights on the Atlas plan while it is picked (#1460, frame 27: "selecting a way lights it on the plan"). -->
  <AppButton
    v-if="placed"
    variant="ghost"
    size="icon-xs"
    :icon="IconLocation"
    :active="lit"
    :aria-pressed="lit"
    tooltip="Show on the plan"
    class="shrink-0"
    @click="ui.atlasLitWayId = lit ? null : doorId"
  />
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconLocation } from "@/lib/icons";
import { useLocationsUiStore } from "@/stores/ui/locations";

/** `placed`: the way has an edge on the plan; one that does not has nothing to light. */
const { doorId, placed } = defineProps<{ doorId: string; placed: boolean }>();

const ui = useLocationsUiStore();
const lit = computed(() => ui.atlasLitWayId === doorId);
</script>
