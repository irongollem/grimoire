<template>
  <div class="flex min-w-0 flex-col gap-2">
    <div
      v-if="headers !== 'hidden'"
      class="grid gap-2"
      :class="headers === 'sticky' ? 'sticky top-0 z-10 bg-card' : ''"
      :style="columnsStyle"
      role="row"
    >
      <component
        :is="editing ? AppButton : 'div'"
        v-for="index in visibleLanes"
        :key="`h-${index}`"
        v-bind="editing ? { variant: 'ghost', size: 'inline-xs', block: true, class: 'justify-start' } : {}"
        class="flex min-w-0 items-center gap-1.5 border-b-2 pb-1 text-eyebrow font-bold text-foreground"
        :class="LANE_RULE[laneAt(index).category]"
        :aria-label="editing ? `Edit ${laneName(index)}` : undefined"
        @click="editing ? emit('laneActivate', index) : undefined"
      >
        <span class="truncate">{{ laneName(index) }}</span>
        <!-- One dot = one at a time, two = together. The words are for assistive tech. -->
        <span class="ms-auto flex shrink-0 gap-0.5 text-muted-foreground" :title="RULE_WORDS[laneAt(index).rule]">
          <span class="h-1 w-1 rounded-full bg-current" aria-hidden="true" />
          <span v-if="laneAt(index).rule === 'together'" class="h-1 w-1 rounded-full bg-current" aria-hidden="true" />
          <span class="sr-only">{{ RULE_WORDS[laneAt(index).rule] }}</span>
        </span>
      </component>
    </div>

    <div class="grid" :class="size === 'sm' ? 'gap-1.5' : 'gap-2'" :style="columnsStyle" role="grid">
      <div
        v-for="cell in shownCells"
        :key="`${cell.lane}:${cell.row}`"
        class="relative min-w-0"
        :data-cell="`${cell.lane}:${cell.row}`"
        @dragover="onDragOver($event, cell)"
        @dragleave="onDragLeave(cell)"
        @drop="onDrop($event, cell)"
      >
        <DeckPad
          :cell="cell"
          :size="size"
          :tool="tool"
          :editing="editing"
          :hold-to-edit="holdToEdit"
          :selected="selectedPadId !== undefined && cell.padId !== null && cell.padId === selectedPadId"
          :drop-over="overKey === keyOf(cell)"
          @press="(p) => emit('press', { lane: cell.lane, row: cell.row, ...p })"
          @release="emit('release', { lane: cell.lane, row: cell.row })"
          @pad-volume="(value) => emit('padVolume', { lane: cell.lane, row: cell.row, value })"
          @select="emit('select', { lane: cell.lane, row: cell.row, padId: cell.padId })"
          @edit="(anchor) => cell.padId !== null && emit('edit', { padId: cell.padId, anchor })"
          @hold="cell.padId !== null && emit('hold', { lane: cell.lane, row: cell.row, padId: cell.padId })"
          @next-track="emit('nextTrack', { lane: cell.lane, row: cell.row })"
          @keep-mix="cell.padId !== null && emit('keepMix', { padId: cell.padId })"
        />
        <!-- A sibling of the pad, not a child: a button cannot sit inside a button. -->
        <AppButton
          v-if="cell.guest !== null && cell.padId === null"
          variant="ghost"
          size="icon-2xs"
          class="absolute end-1.5 top-1.5 z-20 pointer-coarse:size-9"
          :icon="IconPin"
          aria-label="Keep on deck"
          tooltip="Keep it on the deck as a pad"
          data-guest-keep
          @click="emit('keep', { lane: cell.lane, row: cell.row })"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconPin } from "@/lib/icons";
import DeckPad from "./DeckPad.vue";
import type { DeckCellView, DeckLaneView, DeckTool } from "@/lib/audio/deck/deckSurface";
import type { DeckLaneRule, SoundCategory } from "@/types/sound.types";

/**
 * The deck's lanes and pads (#1136). It lays out what the snapshot says and
 * re-emits every pad event with the cell's own lane and row, so the controller
 * never has to know which column is on screen: the phone shows four lanes at a
 * time (`laneStart`, `laneCount`), the one-row bar one row (`rowStart`), and a
 * press still names its true lane and row.
 */

const {
  lanes,
  cells,
  rows,
  rowStart = 0,
  laneStart = 0,
  laneCount,
  size,
  tool,
  editing = false,
  holdToEdit = false,
  selectedPadId,
  headers = "shown",
} = defineProps<{
  lanes: readonly DeckLaneView[];
  cells: readonly DeckCellView[];
  rows: number;
  /** First row shown; the one-row bar steps through the page. `rows` counts from here. */
  rowStart?: number;
  /** First lane shown; the phone pages through four at a time. */
  laneStart?: number;
  /** How many lanes are shown; every lane when absent. */
  laneCount?: number;
  /** `lg` is the /soundboard page's own deck: the design's 120px rows, with room for a scene's or playlist's second line. */
  size: "sm" | "md" | "lg";
  tool: DeckTool;
  /** The deck is unlocked: lane headers are buttons, pads can be dragged, empty slots are "+" buttons. */
  editing?: boolean;
  /** A long touch hold on a pad opens its sheet (the soundboard page; the dock has none). */
  holdToEdit?: boolean;
  selectedPadId?: string;
  /** Lane names above the grid: shown, kept in view while the grid scrolls, or left off (the one-row bar). */
  headers?: "shown" | "sticky" | "hidden";
}>();

const emit = defineEmits<{
  press: [payload: { lane: number; row: number; velocity?: number }];
  release: [payload: { lane: number; row: number }];
  padVolume: [payload: { lane: number; row: number; value: number }];
  select: [payload: { lane: number; row: number; padId: string | null }];
  /** A guest pad's Keep was pressed. */
  keep: [payload: { lane: number; row: number }];
  /** The pad's quill was pressed: open the quick editor on that pad. */
  edit: [payload: { padId: string; anchor: HTMLElement }];
  /** A long touch hold on a pad: open its sheet. */
  hold: [payload: { lane: number; row: number; padId: string }];
  /** A playlist pad's next-track button. */
  nextTrack: [payload: { lane: number; row: number }];
  /** A pad's mix dot: write the live mix to the pad. */
  keepMix: [payload: { padId: string }];
  /** Editing: a header was pressed, to edit that lane. */
  laneActivate: [index: number];
  /** Editing: something was dropped on a slot. */
  drop: [payload: { lane: number; row: number; event: DragEvent }];
}>();

const LANE_RULE: Record<SoundCategory, string> = {
  music: "border-pad-music",
  ambient: "border-pad-ambient",
  effects: "border-pad-effects",
};
const RULE_WORDS: Record<DeckLaneRule, string> = {
  one: "One at a time",
  together: "Plays together",
};

const count = computed(() => (laneCount === undefined ? lanes.length : laneCount));
const visibleLanes = computed(() => {
  const last = Math.min(lanes.length, laneStart + count.value);
  const out: number[] = [];
  for (let i = laneStart; i < last; i++) out.push(i);
  return out;
});
const columnsStyle = computed(() => ({
  gridTemplateColumns: `repeat(${visibleLanes.value.length}, minmax(0, 1fr))`,
}));

const shownCells = computed(() => {
  const first = laneStart;
  const last = laneStart + visibleLanes.value.length;
  return cells.filter((c) => c.lane >= first && c.lane < last && c.row >= rowStart && c.row < rowStart + rows);
});

function laneAt(index: number): DeckLaneView {
  const lane = lanes[index];
  if (lane === undefined) throw new Error(`DeckGrid: no lane ${index}`);
  return lane;
}
function laneName(index: number): string {
  const name = laneAt(index).name;
  return name === "" ? `Lane ${index + 1}` : name;
}

// ── Editing: every slot is a drop target ─────────────────────────────

const keyOf = (cell: DeckCellView): string => `${cell.lane}:${cell.row}`;
const overKey = ref<string | null>(null);

function onDragOver(event: DragEvent, cell: DeckCellView): void {
  if (!editing) return;
  event.preventDefault();
  overKey.value = keyOf(cell);
}
function onDragLeave(cell: DeckCellView): void {
  if (overKey.value === keyOf(cell)) overKey.value = null;
}
function onDrop(event: DragEvent, cell: DeckCellView): void {
  if (!editing) return;
  event.preventDefault();
  overKey.value = null;
  emit("drop", { lane: cell.lane, row: cell.row, event });
}
</script>
