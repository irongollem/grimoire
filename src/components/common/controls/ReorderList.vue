<template>
  <div>
    <ol ref="dragListRef" class="space-y-1">
      <li
        v-for="(item, i) in items"
        :key="item.id"
        class="relative flex items-center rounded-md border border-border bg-card select-none transition-colors"
        :class="[compact ? 'gap-2 px-2 py-1' : 'gap-3 px-3 py-2', { 'opacity-40': draggingIdx === i }]"
      >
        <!-- Drop insertion line — shown above the target row -->
        <div
          v-if="overIdx === i && draggingIdx !== null && draggingIdx !== i"
          class="absolute inset-x-1 top-0 h-0.5 rounded-full bg-primary z-10"
          style="transform: translateY(-50%)"
        />
        <!-- Drag handle; with focus, the arrow keys move the row -->
        <button
          type="button"
          data-testid="reorder-handle"
          :data-handle="item.id"
          :aria-label="`Reorder ${item.label}: up and down arrow keys move it`"
          class="cursor-grab active:cursor-grabbing text-muted-foreground touch-none pointer-coarse:flex pointer-coarse:size-11 pointer-coarse:items-center pointer-coarse:justify-center"
          :class="compact ? 'pointer-coarse:-my-1 pointer-coarse:-ml-2' : 'pointer-coarse:-my-2 pointer-coarse:-ml-3'"
          @pointerdown.prevent="onHandlePointerDown(i, $event)"
          @keydown.up.prevent="step(i, -1)"
          @keydown.down.prevent="step(i, 1)"
        >
          <IconDrag class="h-4 w-4 shrink-0" />
        </button>
        <!-- Only the name fades for a hidden row: its handle and trailing control still work. -->
        <component :is="item.icon" class="h-4 w-4 shrink-0 text-muted-foreground" :class="{ 'opacity-50': item.dimmed }" />
        <span class="min-w-0 flex-1" :class="{ 'opacity-50': item.dimmed }">
          <span class="block text-label-lg" :class="{ truncate: compact }">{{ item.label }}</span>
          <span
            v-if="item.sub"
            data-testid="reorder-sub"
            class="block text-caption text-muted-foreground"
            :class="{ truncate: compact }"
          >{{ item.sub }}</span>
        </span>
        <span
          v-if="i < badgeCount"
          data-testid="reorder-badge"
          class="text-label px-1.5 py-0.5 rounded bg-primary/15 text-primary shrink-0"
        >{{ badgeLabel }}</span>
        <slot name="trailing" :item="item" :badged="i < badgeCount" />
      </li>
    </ol>

    <!-- Drag ghost — floats with the pointer during reorder (visible on iOS touch) -->
    <Teleport to="body">
      <div
        v-if="ghostItem"
        data-testid="reorder-ghost"
        class="fixed z-9999 pointer-events-none flex items-center gap-3 rounded-md border border-primary/60 bg-card px-3 py-2 shadow-2xl"
        :style="{
          top: ghostY + 'px',
          left: ghostLeft + 'px',
          width: ghostWidth + 'px',
          transform: 'translateY(-50%)',
        }"
      >
        <IconDrag class="h-4 w-4 shrink-0 text-muted-foreground" />
        <component :is="ghostItem.icon" class="h-4 w-4 shrink-0 text-muted-foreground" />
        <span class="text-label-lg flex-1">{{ ghostItem.label }}</span>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts" generic="T extends { id: string; label: string; icon: Component; sub?: string; dimmed?: boolean }">
/** A list reordered by dragging each row's handle; it holds no order of its own. */
import { ref, computed, nextTick, onBeforeUnmount, type Component } from "vue";
import { IconDrag } from "@/lib/icons";

const { items, badgeCount = 0, badgeLabel, compact = false } = defineProps<{
  items: readonly T[];
  /** The first this-many rows carry the badge. */
  badgeCount?: number;
  badgeLabel?: string;
  /** Tighter rows, one line each, for a narrow column such as the sidebar. */
  compact?: boolean;
}>();

const emit = defineEmits<{ reorder: [ids: string[]] }>();

defineSlots<{ trailing?: (props: { item: T; badged: boolean }) => unknown }>();

const dragListRef = ref<HTMLElement | null>(null);
const draggingIdx = ref<number | null>(null);
const overIdx     = ref<number | null>(null);

const ghostY     = ref(0);
const ghostLeft  = ref(0);
const ghostWidth = ref(280);
const ghostItem  = computed(() =>
  draggingIdx.value !== null ? (items[draggingIdx.value] ?? null) : null
);

function getOverIndex(clientY: number): number {
  if (!dragListRef.value) return 0;
  const rows = Array.from(dragListRef.value.children) as HTMLElement[];
  for (let i = 0; i < rows.length; i++) {
    const rect = rows[i].getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) return i;
  }
  return rows.length - 1;
}

function onMove(e: PointerEvent) {
  overIdx.value = getOverIndex(e.clientY);
  ghostY.value  = e.clientY;
}

function move(from: number, to: number) {
  const ids = items.map((item) => item.id);
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved);
  emit("reorder", ids);
}

function onUp() {
  const from = draggingIdx.value;
  const to = overIdx.value;
  endDrag();
  if (from === null || to === null || from === to) return;
  move(from, to);
}

/** Puts focus on a row's handle once the list has redrawn. */
async function focusHandle(id: string) {
  await nextTick();
  dragListRef.value?.querySelector<HTMLElement>(`[data-handle="${CSS.escape(id)}"]`)?.focus();
}
defineExpose({ focusHandle });

/** One place up or down by keyboard; focus stays with the row, which the redraw would drop. */
function step(index: number, by: -1 | 1) {
  const to = index + by;
  const item = items[index];
  if (!item || to < 0 || to >= items.length) return;
  move(index, to);
  void focusHandle(item.id);
}

/** Ends the drag without moving anything; also what a cancelled pointer does. */
function endDrag() {
  draggingIdx.value = null;
  overIdx.value     = null;
  window.removeEventListener("pointermove", onMove);
  window.removeEventListener("pointerup", onUp);
  window.removeEventListener("pointercancel", endDrag);
}

function onHandlePointerDown(index: number, e: PointerEvent) {
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

  const listRect = dragListRef.value?.getBoundingClientRect();
  ghostLeft.value  = listRect?.left ?? 0;
  ghostWidth.value = listRect?.width ?? 280;
  ghostY.value     = e.clientY;

  draggingIdx.value = index;
  overIdx.value     = index;

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", endDrag);
}

onBeforeUnmount(endDrag);
</script>
