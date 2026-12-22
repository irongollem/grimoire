<template>
  <!--
    The phone's top row over the map (#1460, frame 17): ONE row of slips. Places and "Up: <parent>" at the left, a
    full-view button and the "…" of the map's tools at the right. The crumb's trail is left to the sheet, which
    names the places above; a borrowed map's note drops to a line of its own under the row, since the frame has
    no room beside the buttons for it.
  -->
  <div class="pointer-events-none flex w-full flex-col gap-2 *:pointer-events-auto" data-testid="phone-top-row">
    <div class="flex w-full items-start justify-between gap-2">
      <div class="flex min-w-0 items-start gap-2">
        <div data-slip class="shrink-0 bg-card p-1">
          <AppButton variant="subtle" size="md" :icon="IconList" label="Places" data-testid="phone-places" @click="emit('places')" />
        </div>
        <div v-if="up" data-slip class="min-w-0 bg-card p-1">
          <AppButton
            variant="subtle"
            size="md"
            class="max-w-full min-w-0 overflow-hidden whitespace-nowrap [&>span]:truncate"
            :icon="IconArrowUp"
            :label="up.name"
            :aria-label="`Up to ${up.name}`"
            data-testid="phone-up"
            @click="emit('up')"
          />
        </div>
      </div>
      <div class="flex shrink-0 items-start gap-2">
        <div data-slip class="bg-card p-1">
          <AppButton
            variant="subtle"
            size="icon-sm"
            class="size-11"
            :icon="expanded ? IconMinimize : IconMaximize"
            :tooltip="expanded ? 'Show the place again' : 'The map, full view'"
            :aria-pressed="expanded"
            data-testid="phone-expand"
            @click="emit('expand')"
          />
        </div>
        <div v-if="$slots.more" data-slip class="bg-card p-1"><slot name="more" /></div>
      </div>
    </div>
    <p v-if="note" data-slip class="max-w-full self-start truncate bg-card px-3 py-1 text-caption text-muted-foreground">{{ note }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconArrowUp, IconList, IconMaximize, IconMinimize } from "@/lib/icons";

const { name, borrowedFrom = null, pinned = false } = defineProps<{
  /** The place above; null at a root. */
  up: { id: string; name: string } | null;
  /** The place on the table, for the borrowed map's note. */
  name: string;
  /** The place whose map is shown, when it is not this one's. */
  borrowedFrom?: string | null;
  /** This place is marked on that map. */
  pinned?: boolean;
  /** The sheet is down to its handle: the map is what is on screen. */
  expanded?: boolean;
}>();

const emit = defineEmits<{ places: []; up: []; expand: [] }>();

const note = computed(() => (borrowedFrom === null ? null : pinned ? `${name}, on ${borrowedFrom}'s map` : `${borrowedFrom}'s map`));
</script>
