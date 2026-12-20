<template>
  <div v-if="loading" class="flex h-dvh items-center justify-center bg-background">
    <LoadingSpinner />
  </div>

  <div v-else-if="placeName === null || !offered" class="flex h-dvh items-center justify-center bg-background">
    <EmptyState
      :title="placeName === null ? 'Could not open this place' : 'No rolled map for this place'"
      :description="placeName === null ? 'It may have been deleted, or belong to another campaign.' : refusal"
    >
      <template #action>
        <AppButton :to="backTo" variant="outline" :label="placeName === null ? 'Back to the Atlas' : 'Back to the place'" />
      </template>
    </EmptyState>
  </div>

  <div v-else class="flex h-dvh flex-col bg-background text-foreground md:landscape:flex-row lg:flex-row">
    <main
      class="relative flex shrink-0 items-center justify-center bg-muted/40 p-2 md:landscape:min-h-0 md:landscape:min-w-0 md:landscape:flex-1 lg:min-h-0 lg:min-w-0 lg:flex-1"
      :aria-busy="busy"
    >
      <canvas
        v-show="ready || sketching"
        ref="canvas"
        width="1600"
        height="1131"
        class="h-auto max-h-[45dvh] w-auto max-w-full shadow-lg md:landscape:max-h-full lg:max-h-full"
        role="img"
        :aria-label="`Rolled map of ${placeName}`"
      />
      <!-- The marks belong to the picture, not to a sketch of the next one. -->
      <div v-show="!sketching" class="contents"><slot name="layers" /></div>
      <LoadingSpinner v-if="!ready && !sketching && !failure" :message="surveying" />
      <div v-if="(ready || sketching) && busy" class="pointer-events-none absolute top-3 left-3">
        <BannerLoader class="h-8" />
      </div>
      <div
        v-if="changed"
        role="alert"
        class="absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive bg-card p-3"
      >
        <p class="text-body">{{ changed }}</p>
        <AppButton variant="outline" size="md" label="Load the place again" @click="$emit('reload')" />
      </div>
      <div
        v-else-if="failure"
        role="alert"
        class="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive bg-card p-3"
      >
        <p class="text-body">The map could not be drawn: {{ failure }}</p>
        <AppButton variant="outline" size="md" label="Try again" @click="$emit('retry')" />
      </div>
    </main>

    <aside
      class="flex min-h-0 flex-1 flex-col border-t border-border bg-card md:landscape:w-85 md:landscape:flex-none md:landscape:border-t-0 md:landscape:border-l lg:w-85 lg:flex-none lg:border-t-0 lg:border-l"
    >
      <!-- The right padding keeps the controls clear of the chat tab, which floats on the screen's right edge. -->
      <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 pr-11 lg:p-6 lg:pr-11">
        <header class="flex items-start gap-2">
          <AppButton
            :to="backTo"
            variant="ghost"
            fill="muted"
            size="icon-sm"
            class="shrink-0"
            :icon="IconChevronLeft"
            aria-label="Back to the place"
            tooltip="Back to the place"
          />
          <div class="flex min-w-0 flex-col gap-1">
            <p class="flex items-center gap-1 text-eyebrow text-primary">Roll a map <AppButton as="span" variant="tinted" size="xs" tone="info" emphasis="outline" label="Beta" tooltip="New, and still being tested by DMs: expect rough edges" /> <ManualHelpLink page="rolled-maps-towns-and-lands" tooltip="How rolled maps work" /></p>
            <h1 class="text-title wrap-break-word">{{ placeName }}</h1>
            <p v-if="summary" class="text-body italic">{{ summary }}</p>
          </div>
        </header>

        <slot />
      </div>

      <div class="flex shrink-0 gap-2 border-t border-border p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:px-6">
        <AppButton variant="outline" size="md" class="flex-1 justify-center" label="Reroll" :disabled="rerollDisabled" @click="$emit('reroll')" />
        <AppButton
          variant="primary"
          size="md"
          class="flex-1 justify-center"
          label="Keep this map"
          :disabled="keepDisabled"
          :loading="keeping"
          @click="$emit('keep')"
        />
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
/**
 * The frame of a "Roll a map" screen (#1456, design 12 frame 05), full screen: the picture on the left (or top),
 * the panel beside it, and Reroll and Keep under the panel. It knows nothing of towns or lands.
 */
import { useTemplateRef } from "vue";
import type { RouteLocationRaw } from "vue-router";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import { IconChevronLeft } from "@/lib/icons";

defineProps<{
  loading: boolean;
  /** Null when the place could not be opened. */
  placeName: string | null;
  /** This maker can roll a map for the place; `refusal` says why when it cannot. */
  offered: boolean;
  refusal: string;
  backTo: RouteLocationRaw;
  /** A picture has landed. */
  ready: boolean;
  /** The canvas shows the map growing, ahead of its picture. */
  sketching?: boolean;
  busy: boolean;
  /** Why the last drawing failed. */
  failure: string | null;
  /** Why Keep was refused because the place changed elsewhere. */
  changed: string | null;
  /** What the spinner says before the first picture. */
  surveying: string;
  summary: string;
  rerollDisabled: boolean;
  keepDisabled: boolean;
  keeping: boolean;
}>();

defineEmits<{ reload: []; retry: []; reroll: []; keep: [] }>();

/** The picture's canvas: the maker paints it and lays its tools over it. */
defineExpose({ canvas: useTemplateRef<HTMLCanvasElement>("canvas") });
</script>
