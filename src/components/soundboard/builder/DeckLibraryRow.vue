<template>
  <li
    class="group flex items-center gap-2 rounded-md border px-2 py-1.5 transition-colors hover:border-border hover:bg-secondary/40"
    :class="[canPlace ? 'cursor-pointer' : 'cursor-grab', highlighted ? 'border-primary bg-primary/10' : 'border-transparent']"
    :data-row-key="row.key"
    :aria-current="highlighted ? 'true' : undefined"
    draggable="true"
    :tabindex="canPlace ? 0 : undefined"
    @dragstart="onDragStart"
    @click="onPlace"
    @keydown.enter.self.prevent="onPlace"
  >
    <KindGlyph :kind="row.kind" :count="row.count" :class="[PAD_ICON[row.hue], row.count !== null ? 'me-1' : '']" />
    <span class="min-w-0 flex-1">
      <span class="block truncate text-body text-foreground">{{ row.name }}</span>
      <span class="block truncate text-caption-sm text-muted-foreground">
        {{ row.meta }}<template v-if="onPage"> · on this page</template>
      </span>
    </span>
    <AppButton
      variant="ghost"
      size="icon-xs"
      icon-size="md"
      :icon="playing ? IconStop : IconPlay"
      :tooltip="playing ? 'Stop preview' : 'Preview'"
      :aria-label="playing ? `Stop ${row.name}` : `Preview ${row.name}`"
      @click.stop="emit('preview')"
    />
    <AppButton
      variant="ghost"
      size="icon-xs"
      icon-size="md"
      :icon="IconEdit"
      :aria-label="`Edit ${row.name}`"
      tooltip="Edit"
      @click.stop="emit('edit')"
    />
  </li>
</template>

<script setup lang="ts">
import { IconEdit, IconPlay, IconStop } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import { PAD_ICON } from "@/lib/audio/soundCategories";
import KindGlyph from "../KindGlyph.vue";
import { dragTypeFor, type LibraryRow } from "./libraryRows";

const { row, onPage, canPlace, playing, highlighted = false } = defineProps<{
  row: LibraryRow;
  onPage: boolean;
  canPlace: boolean;
  playing: boolean;
  /** The row the DM was sent to (a track just made). */
  highlighted?: boolean;
}>();
const emit = defineEmits<{ place: []; preview: []; edit: [] }>();

function onDragStart(event: DragEvent) {
  const data = event.dataTransfer;
  if (data === null) return;
  data.setData(dragTypeFor(row.placement), row.placement.id);
  data.setData("text/plain", row.name);
  data.effectAllowed = "copy";
}

// A click places only into a selected empty slot; otherwise the row is for dragging.
function onPlace() {
  if (canPlace) emit("place");
}
</script>
