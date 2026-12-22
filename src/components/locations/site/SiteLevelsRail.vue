<template>
  <div class="flex w-full flex-col gap-1.5 lg:w-40 lg:shrink-0" role="list" aria-label="Levels">
    <h3 class="text-label-lg font-semibold text-muted-foreground">Levels</h3>
    <AppButton
      v-for="(level, i) in levels"
      :key="level.id"
      variant="ghost"
      size="sm"
      block
      role="listitem"
      :active="level.id === activeId"
      :aria-current="level.id === activeId ? 'true' : undefined"
      class="min-w-0 justify-start gap-2 rounded-md border border-transparent px-2 py-1.5"
      :class="level.id === activeId ? 'border-primary/60 bg-primary/10' : 'hover:border-primary/40'"
      @click="$emit('select', level.id)"
    >
      <div class="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded bg-muted">
        <img v-if="shownArt(level.thumbnailUrl)" :src="shownArt(level.thumbnailUrl)!" alt="" class="h-full w-full object-cover" />
        <!-- A Drawing's walls, doors and props are its standing half, a second
             bake of the same size: drawn over the ground in the same box. -->
        <img
          v-if="shownArt(level.thumbnailUrl) && shownArt(level.thumbnailStandUrl)"
          :src="shownArt(level.thumbnailStandUrl)!"
          alt=""
          class="absolute inset-0 h-full w-full object-cover"
        />
        <!-- A blank-grid level (#884): a map layer exists, just no picture to
             thumbnail — the grid glyph says "a plan, no art yet", distinct
             from "no map yet" below. -->
        <IconGrid v-else-if="level.hasMap" class="h-3.5 w-3.5 text-muted-foreground/50" aria-hidden="true" />
        <!-- No map yet — an add glyph in the thumbnail's place, not a map
             icon standing in for a map that isn't there (#868, frame 06). -->
        <IconAdd v-else class="h-3.5 w-3.5 text-muted-foreground/50" aria-hidden="true" />
      </div>
      <div class="min-w-0 flex-1">
        <p class="truncate text-left text-caption font-semibold text-foreground">{{ i + 1 }} · {{ level.name }}</p>
        <p class="truncate text-left text-caption-sm text-muted-foreground">{{ subtitle(level) }}</p>
      </div>
    </AppButton>
  </div>
</template>

<script setup lang="ts">
/**
 * The levels rail (#868, frame 06): "not a new table — it lists this site's
 * children that are themselves sites, ordered by `sort_order`." Purely
 * presentational; `SiteLevelsColumn` decides WHICH site's children to show
 * (this site's own, when it has any; otherwise its parent's, marking this
 * one active) because that decision needs the Atlas index, which this
 * component has no business holding.
 */
import AppButton from "@/components/common/controls/AppButton.vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { IconAdd, IconGrid } from "@/lib/icons";

export interface SiteLevelSummary {
  id: string;
  name: string;
  /** The primary image layer's url — Drawing if there is one, else Picture,
   *  else null (#884: was the raw `map_url`; a level's map may now be a
   *  Drawing, or a blank grid with no image at all). */
  thumbnailUrl: string | null;
  /** The Drawing's standing half (walls, doors, props), drawn over the
   *  thumbnail; null for a Picture, and for a Drawing published before the split. */
  thumbnailStandUrl: string | null;
  /** Whether this level has ANY map layer — Picture, Drawing, or a blank
   *  grid. A blank grid has `thumbnailUrl === null` but `hasMap === true`. */
  hasMap: boolean;
  roomCount: number;
  clearedCount: number;
  exploredCount: number;
}

// Hide AI art (#1178): an AI-made level picture leaves its thumbnail empty; the glyph below stands in.
const { shownArt } = useHideAiArt();

const { levels } = defineProps<{
  /** Already in display order (`compareSiblings`). */
  levels: SiteLevelSummary[];
  activeId: string | null;
}>();

defineEmits<{ select: [id: string] }>();

function subtitle(level: SiteLevelSummary): string {
  if (!level.hasMap) return "No map yet";
  if (!level.roomCount) return "No rooms yet";
  if (level.clearedCount > 0) return `${level.roomCount} rooms · cleared ${level.clearedCount}`;
  if (level.exploredCount === 0) return `${level.roomCount} rooms · unexplored`;
  return `${level.roomCount} rooms`;
}
</script>
