<template>
  <!-- Rolling through a window (decision 7): whose map the changes land on, and the way out to a map of its own. -->
  <div class="flex flex-col items-start gap-2 rounded-md border border-border bg-muted/30 p-3">
    <p class="text-caption text-muted-foreground">
      {{ through.placeName }} is a window on {{ hostName }}'s map. What you change here, a reroll included, changes {{ hostName }}'s whole map.
    </p>
    <AppButton
      variant="outline"
      size="sm"
      :icon="IconDice"
      :label="`Give ${through.placeName} a map of its own`"
      :disabled="disabled"
      @click="ownMap"
    />
  </div>
</template>

<script setup lang="ts">
import { useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconDice } from "@/lib/icons";
import { generateMapRoute } from "@/lib/locations/placeRoute";
import type { WindowSession } from "@/mapwright/composables/useRollSession";

const { through, hostName, disabled, mayDrop } = defineProps<{
  through: WindowSession;
  hostName: string;
  disabled: boolean;
  /** Asks first when something brushed through the window is unkept. */
  mayDrop: () => Promise<boolean>;
}>();

const router = useRouter();

async function ownMap() {
  if (await mayDrop()) await router.replace({ path: generateMapRoute(through.placeId), query: { own: "1" } });
}
</script>
