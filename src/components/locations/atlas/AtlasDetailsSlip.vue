<template>
  <!-- The folded details card (design 13, frame 01): picture, name, "Town · 34 inside" (or "Town · placing"), the DM's Present and unfold. -->
  <div data-slip class="flex w-max max-w-full items-center gap-2 rounded-md border border-border bg-card p-1.5">
    <div class="size-11 shrink-0 overflow-hidden rounded" :style="{ backgroundColor: typeColor + '22' }">
      <FocalImage
        v-if="picture"
        :src="picture"
        :alt="location.name"
        format="portrait"
        :render-width="200"
        record
        class="size-full object-cover"
      />
    </div>
    <div class="min-w-0">
      <p class="max-w-48 truncate text-heading-xs font-bold text-foreground">{{ location.name || "Unnamed Location" }}</p>
      <p class="text-caption text-muted-foreground">{{ subtitle }}</p>
    </div>
    <slot />
    <AppButton variant="subtle" size="icon-sm" :icon="IconChevronLeft" aria-label="Show the details" @click="emit('open')" />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { useLowArt } from "@/composables/useLowArt";
import { useLocationsUiStore } from "@/stores/ui/locations";
import { IconChevronLeft } from "@/lib/icons";
import type { AtlasIndex } from "@/lib/locations/tree";
import { LOCATION_TYPE_COLORS, LOCATION_TYPE_LABELS, type Location } from "@/types/location.types";

const { index, location } = defineProps<{ index: AtlasIndex; location: Location }>();
const emit = defineEmits<{ open: [] }>();

const ui = useLocationsUiStore();
const { lowArt } = useLowArt();
const { shownArt } = useHideAiArt();
const picture = computed(() => (lowArt.value ? null : shownArt(location.image_url)));
const typeColor = computed(() => LOCATION_TYPE_COLORS[location.location_type]);
const subtitle = computed(() => {
  const type = LOCATION_TYPE_LABELS[location.location_type];
  if (ui.atlasPlacing) return `${type} · placing`;
  const inside = index.descendantCount.get(location.id);
  return inside ? `${type} · ${inside} inside` : type;
});
</script>
