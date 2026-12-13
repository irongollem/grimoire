<template>
  <li
    class="flex items-center gap-2 rounded-md border px-2 py-1.5 transition-colors hover:bg-secondary/40"
    :class="[
      fresh ? 'border-primary/40 bg-primary/10' : 'border-transparent hover:border-border',
      highlighted ? 'border-primary bg-primary/20' : '',
      draggable ? 'cursor-grab' : '',
    ]"
    :data-row-key="row.key"
    :aria-current="highlighted ? 'true' : undefined"
    :draggable="draggable"
    @dragstart="onDragStart"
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
      class="pointer-coarse:size-11"
      :icon="playing ? IconStop : IconPlay"
      :tooltip="playing ? 'Stop preview' : 'Preview'"
      :aria-label="playing ? `Stop ${row.name}` : `Preview ${row.name}`"
      @click.stop="emit('preview')"
    />
    <AppButton
      variant="ghost"
      size="icon-xs"
      icon-size="md"
      class="pointer-coarse:size-11"
      :icon="IconEdit"
      :aria-label="`Edit ${row.name}`"
      tooltip="Edit"
      @click.stop="emit('edit')"
    />
    <!-- On a phone nothing can be dragged, so the + says in words what it does. -->
    <AppButton
      v-if="phone"
      variant="outline"
      size="sm"
      class="shrink-0 pointer-coarse:min-h-11"
      :label="targetLabel === null ? 'Add' : 'Put here'"
      :disabled="locked"
      :tooltip="locked ? LOCKED_TIP : undefined"
      :aria-label="`Put ${row.name} on the deck`"
      @click.stop="emit('place')"
    />
    <AppButton
      v-else
      variant="tinted"
      tone="primary"
      size="icon-xs"
      icon-size="md"
      :icon="IconAdd"
      :disabled="locked"
      :tooltip="locked ? LOCKED_TIP : 'Put on the deck'"
      :aria-label="`Put ${row.name} on the deck`"
      @click.stop="emit('place')"
    />
  </li>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconAdd, IconEdit, IconPlay, IconStop } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import { PAD_ICON } from "@/lib/audio/soundCategories";
import KindGlyph from "../KindGlyph.vue";
import { dragTypeFor, type LibraryRow } from "./libraryRows";

const LOCKED_TIP = "Unlock the deck to add";

const {
  row,
  onPage,
  playing,
  locked,
  canDrag,
  targetLabel,
  highlighted = false,
  fresh = false,
} = defineProps<{
  row: LibraryRow;
  onPage: boolean;
  playing: boolean;
  /** The deck is locked: nothing can be added or dragged. Preview and Edit still work. */
  locked: boolean;
  /** False on a phone, whose sheet covers the deck. */
  canDrag: boolean;
  /** The slot an add would fill (phone), or null. */
  targetLabel: string | null;
  /** The row the DM was sent to (a track just made). */
  highlighted?: boolean;
  /** In the "New" section. */
  fresh?: boolean;
}>();
const emit = defineEmits<{ place: []; preview: []; edit: [] }>();

const draggable = computed(() => canDrag && !locked);
const phone = computed(() => !canDrag);

function onDragStart(event: DragEvent) {
  const data = event.dataTransfer;
  if (data === null || !draggable.value) {
    event.preventDefault();
    return;
  }
  data.setData(dragTypeFor(row.placement), row.placement.id);
  data.setData("text/plain", row.name);
  data.effectAllowed = "copy";
}
</script>
