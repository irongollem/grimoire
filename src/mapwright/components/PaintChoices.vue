<template>
  <div class="flex flex-col gap-3">
    <SegmentedControl v-model="look" :options="LOOKS" wrap aria-label="Look" />
    <AppCheckbox v-model="smallNames" :label="maker === 'land' ? 'Village names' : 'Street names'" />
    <label class="flex flex-col gap-1">
      <span class="text-label text-muted-foreground">Anything to add (optional)</span>
      <textarea
        v-model="direction"
        rows="2"
        maxlength="300"
        placeholder="e.g. late autumn, first frost on the fields"
        class="w-full resize-none rounded-md border border-border bg-muted/40 px-2 py-1.5 text-body text-foreground placeholder:text-muted-foreground/50 focus:ring-1 focus:ring-ring focus:outline-none"
      />
    </label>
  </div>
</template>

<script setup lang="ts">
/**
 * What a painting is asked for with (#1456): the look, whether it letters the small names, and the DM's words. The
 * first try and every later one ask here.
 */
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import type { MapRecipe } from "@/mapwright/public/placeRecipe";
import { MAP_PAINT_LOOKS, type MapPaintLookId } from "@edge-shared/mapStylePrompt.ts";

const LOOKS = MAP_PAINT_LOOKS.map((l) => ({ value: l.id, label: l.label }));

defineProps<{ maker: MapRecipe["maker"] }>();
const look = defineModel<MapPaintLookId>("look", { required: true });
/** A land's villages, hamlets and watch towers, or a town's streets. */
const smallNames = defineModel<boolean>("smallNames", { required: true });
const direction = defineModel<string>("direction", { required: true });
</script>
