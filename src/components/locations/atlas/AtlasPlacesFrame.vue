<template>
  <!-- Folded (#1460, design 13 frames 01 and 15): "Places · 250" and search. -->
  <div v-if="!open" data-slip class="flex w-max gap-1 rounded-md border border-border bg-card p-1">
    <AppButton
      variant="subtle"
      size="sm"
      :icon="IconList"
      :label="count === null ? 'Places' : `Places · ${count}`"
      data-testid="atlas-places-unfold"
      @click="unfoldPlaces(false)"
    />
    <AppButton
      variant="subtle"
      size="icon-sm"
      :icon="IconSearch"
      aria-label="Search places"
      data-testid="atlas-places-search"
      @click="unfoldPlaces(true)"
    />
  </div>

  <!-- Open (frames 03 and 26). The torn paper never scrolls or clips; the body inside it does. -->
  <div v-else class="relative h-full w-full lg:w-(--places-w) lg:max-w-full" :style="{ '--places-w': `${width}px` }">
    <!-- Frame 19: on a phone the list is a full-bleed page, not a torn card. -->
    <div class="h-full bg-card" :class="!phone && 'torn rounded-lg border border-border'" :data-unbounded="phone || undefined">
      <div class="flex flex-col" :class="phone ? 'h-full' : 'mx-1.5 my-[0.4375rem] h-[calc(100%-0.875rem)]'">
        <div class="flex shrink-0 flex-col gap-2 px-2.5 pt-2.5 pb-2">
          <div class="flex items-center gap-1.5">
            <h1 class="text-heading-sm font-bold text-foreground">Atlas</h1>
            <slot name="help" />
            <span class="flex-1" />
            <slot name="actions" />
            <AppButton
              variant="subtle"
              size="icon-sm"
              :icon="phone ? IconClose : IconChevronLeft"
              :class="phone && 'size-11'"
              :tooltip="phone ? 'Close places' : 'Fold places'"
              :aria-label="phone ? 'Close places' : 'Fold places'"
              @click="$emit('fold')"
            />
          </div>
          <slot name="tabs" />
          <div v-if="searchable" ref="searchRow" class="flex items-center gap-1.5">
            <ListSearchInput
              v-model="search"
              :inline="false"
              class="min-w-0 flex-1"
              :placeholder="phone && count ? `Search ${count} places` : 'Search places'"
              @keydown.enter="submit"
            />
            <AppSelect v-model="type" size="md" :block="false" aria-label="Location type filter">
              <option v-for="option in TYPE_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </AppSelect>
            <AppButton v-if="hasActiveFilters" variant="subtle" size="body" label="Clear" @click="$emit('clear')" />
          </div>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto border-t border-border px-2.5 pt-2">
          <slot />
        </div>
      </div>
    </div>

    <!-- Drag, arrow keys, double click for the usual width. -->
    <div
      v-if="resizable"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize places card"
      :aria-valuenow="locationsUi.atlasPlacesWidth"
      :aria-valuemin="PLACES_CARD_WIDTH.min"
      :aria-valuemax="PLACES_CARD_WIDTH.max"
      tabindex="0"
      class="group absolute inset-y-0 -right-1.5 z-10 hidden w-3 cursor-col-resize justify-center outline-none lg:flex"
      @pointerdown="startDrag"
      @dblclick="locationsUi.atlasPlacesWidth = PLACES_CARD_WIDTH.initial"
      @keydown.left.prevent="locationsUi.atlasPlacesWidth -= WIDTH_STEP"
      @keydown.right.prevent="locationsUi.atlasPlacesWidth += WIDTH_STEP"
    >
      <span
        class="h-full w-0.5 transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary"
        :class="dragging ? 'bg-primary' : 'bg-transparent'"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * The frame of the Atlas's places card (#1460, design 13 frames 01, 03, 15 and 19): the folded slip, the torn card or
 * the phone's full page, its search row and its width. The DM (`AtlasPlacesCard`) and the player
 * (`PlayerAtlasPlaces`) fill its slots and own their filter state.
 */
import { nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import ListSearchInput from "@/components/common/list/ListSearchInput.vue";
import { IconChevronLeft, IconClose, IconList, IconSearch } from "@/lib/icons";
import { PLACES_CARD_WIDTH, useLocationsUiStore } from "@/stores/ui/locations";
import { LOCATION_TYPE_LABELS } from "@/types/location.types";

const {
  open,
  count,
  searchable = true,
  resizable = true,
} = defineProps<{
  open: boolean;
  /** Places this reader has; null while they are not known. */
  count: number | null;
  phone: boolean;
  width: number;
  hasActiveFilters: boolean;
  searchable?: boolean;
  resizable?: boolean;
}>();
const search = defineModel<string>("search", { required: true });
const type = defineModel<string>("type", { required: true });
const emit = defineEmits<{ fold: []; unfold: []; clear: []; submit: [] }>();

const WIDTH_STEP = 24;
const TYPE_OPTIONS = [
  { value: "all", label: "All types" },
  ...Object.entries(LOCATION_TYPE_LABELS).map(([value, label]) => ({ value, label })),
];

const locationsUi = useLocationsUiStore();

function submit(event: KeyboardEvent) {
  // An Enter that only commits an IME composition is still part of typing.
  if (!event.isComposing) emit("submit");
}

// ── Unfolding ───────────────────────────────────────────────────────────────
const searchRow = useTemplateRef<HTMLElement>("searchRow");
const focusSearchOnOpen = ref(false);
function unfoldPlaces(focusSearch: boolean) {
  focusSearchOnOpen.value = focusSearch;
  emit("unfold");
}
watch(
  () => open && searchable,
  async (shown) => {
    if (!shown || !focusSearchOnOpen.value) return;
    focusSearchOnOpen.value = false;
    await nextTick();
    searchRow.value?.querySelector("input")?.focus();
  },
);

// ── Width ───────────────────────────────────────────────────────────────────
const dragging = ref(false);
let dragStartX = 0;
let dragStartW = 0;
function onDragMove(e: PointerEvent) {
  locationsUi.atlasPlacesWidth = Math.round(dragStartW + e.clientX - dragStartX);
}
function stopDrag() {
  dragging.value = false;
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", stopDrag);
  document.body.style.removeProperty("cursor");
  document.body.style.removeProperty("user-select");
}
function startDrag(e: PointerEvent) {
  if (e.button !== 0) return;
  e.preventDefault();
  dragging.value = true;
  dragStartX = e.clientX;
  dragStartW = locationsUi.atlasPlacesWidth;
  // Keep the resize cursor and stop text selection while the pointer is anywhere on the page.
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", stopDrag);
}
onBeforeUnmount(stopDrag);
</script>
