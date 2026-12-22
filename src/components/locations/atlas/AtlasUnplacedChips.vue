<template>
  <!-- The places still to be put on the map (#958), always under the map bar (frame 03, Q2 "Always, as drawn"): pick
       one, then click where it stands; "Place all" shows them all as ghosts to accept (frame 11). The Here tab's
       button brings the DM's eye here with `reveal`. -->
  <section
    ref="strip"
    data-slip
    data-testid="unplaced-strip"
    tabindex="-1"
    class="flex max-w-full min-w-0 items-center gap-1.5 bg-card px-3 py-2 outline-none transition-shadow duration-500"
    :class="lit ? 'ring-2 ring-primary' : ''"
    aria-label="Places not on this map"
  >
    <template v-if="placing">
      <IconLocation class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
      <span class="text-caption text-primary"
        >{{ touch ? "Tap" : "Click" }} the map to place <strong>{{ placing.name }}</strong></span
      >
      <AppButton variant="ghost" size="inline-xs" label="Cancel" @click="placingChildId = null" />
    </template>
    <template v-else>
      <span class="shrink-0 text-label-lg text-muted-foreground"
        >{{ unplaced.length }} not on the map</span
      >
      <!-- One line: a long list scrolls sideways, so "Place all" stays beside it instead of dropping a row. -->
      <div class="flex min-w-0 items-center gap-1.5 overflow-x-auto" data-testid="unplaced-chips">
        <AppButton
          v-for="child in unplaced"
          :key="child.id"
          variant="subtle"
          size="xs"
          class="shrink-0 gap-1.5 border-dashed whitespace-nowrap"
          :title="child.parent_chain?.length ? `In ${child.parent_chain.join(' › ')}` : undefined"
          @click="placingChildId = child.id"
        >
          <span
            class="h-2 w-2 shrink-0 rounded-full"
            :style="{ backgroundColor: LOCATION_TYPE_COLORS[child.location_type] }"
          />
          <span class="text-caption text-foreground">{{ child.name }}</span>
          <span
            v-if="child.parent_chain?.length"
            class="text-caption-sm text-muted-foreground italic"
            >· {{ child.parent_chain.join(" › ") }}</span
          >
        </AppButton>
      </div>
      <AppButton
        class="shrink-0"
        variant="primary"
        size="xs"
        label="Place all"
        data-testid="place-all"
        :loading="busy"
        @click="emit('place-all')"
      />
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useTemplateRef } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconLocation } from "@/lib/icons";
import { LOCATION_TYPE_COLORS, type LocationType } from "@/types/location.types";

const {
  candidates,
  unplaced,
  busy = false,
  touch = false,
} = defineProps<{
  candidates: ReadonlyArray<{ id: string; name: string }>;
  unplaced: ReadonlyArray<{
    id: string;
    name: string;
    location_type: LocationType;
    parent_chain?: string[];
  }>;
  /** Place all is reading the town's landmarks: a second press waits. */
  busy?: boolean;
  /** A phone: there is no pointer to click with, so the strip says "Tap". */
  touch?: boolean;
}>();

const emit = defineEmits<{ "place-all": [] }>();
const placingChildId = defineModel<string | null>({ required: true });
const placing = computed(() => candidates.find((c) => c.id === placingChildId.value) ?? null);

/** How long the ring that says "here" stays on after the Here tab's button. */
const LIT_MS = 1600;
const strip = useTemplateRef<HTMLElement>("strip");
const lit = ref(false);
let litTimer: ReturnType<typeof setTimeout> | undefined;

/** Bring the strip to the DM's attention: scrolled into view if clipped, ringed for a moment, focus on Place all. */
function reveal(): void {
  const el = strip.value;
  if (!el) return;
  el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  const target = el.querySelector<HTMLElement>('[data-testid="place-all"]') ?? el;
  target.focus();
  lit.value = true;
  clearTimeout(litTimer);
  litTimer = setTimeout(() => (lit.value = false), LIT_MS);
}
onBeforeUnmount(() => clearTimeout(litTimer));
defineExpose({ reveal });
</script>
