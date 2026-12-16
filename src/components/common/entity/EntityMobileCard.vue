<template>
  <!--
    Mobile-only (<md) entity card. Renders one of two layouts via `layout`:
      - "rows"    : a horizontal card row — thumbnail + name/subtitle + foot row + chevron
      - "grid"    : a portrait card for a 2-col grid — image on top, text below

    Generic enough for both NPCs and Monsters; the parent maps each entity to
    these props. The whole card is a <RouterLink> to the detail route.
  -->
  <!-- Grid is a column whose plate and body are the card's direct children: the vellum
       theme's wanted-poster rules (inset framed plate, centred engraved name) key on exactly
       the desktop card's shape, `> .relative.shrink-0.overflow-hidden` and `> .flex.flex-1.flex-col.p-3`. -->
  <!-- Locked, the card is no link at all, so an over-quota entity cannot be opened. -->
  <component
    :is="locked ? 'div' : RouterLink"
    :to="locked ? undefined : to"
    class="rounded-xl border border-border bg-card transition-colors active:border-primary/50"
    :class="[
      layout === 'grid' ? 'flex flex-col overflow-hidden' : 'block',
      (locked || (lowArt && layout === 'grid')) && 'relative',
      lowArt && layout === 'grid' && 'h-22 gap-px px-2.5 pt-2 pb-2',
    ]"
  >
    <CardLockOverlay v-if="locked" />

    <!-- ── Low art (#1179, frame 05): a text catalogue entry, no picture drawn or fetched ── -->
    <template v-if="lowArt">
      <div v-if="layout === 'rows'" class="flex items-center gap-2 pt-2 pr-2 pb-2.5 pl-3.5">
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <div class="flex items-center gap-1.75">
            <span v-if="statusLabel" class="sr-only">{{ statusLabel }}</span>
            <span v-if="statusClass" class="size-1.75 shrink-0 rotate-45" :class="statusClass" />
            <h3 class="truncate text-heading-xs font-bold leading-tight text-foreground">
              {{ title }}
            </h3>
            <IconReveal
              v-if="shared"
              class="ml-auto size-3.5 shrink-0 text-primary"
              aria-label="Shared with players"
            />
          </div>
          <p v-if="subtitle" class="truncate text-caption italic text-muted-foreground">
            {{ subtitle }}
          </p>
          <div v-if="location || badgeText" class="flex items-center justify-between gap-2 text-2xs">
            <span v-if="location" class="min-w-0 truncate font-fell italic text-muted-foreground">
              <IconCompassRose class="mr-1 inline h-3.5 w-3.5 -translate-y-px" />{{ location }}
            </span>
            <span
              v-if="badgeText"
              class="ml-auto inline-flex shrink-0 items-center gap-1.5 text-eyebrow font-bold text-foreground"
            >
              <span class="size-1.75 rotate-45" :class="badgeClass ?? 'bg-muted-foreground'" />{{ badgeText }}
            </span>
          </div>
        </div>
        <svg
          class="size-5 shrink-0 text-muted-foreground"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </div>

      <template v-else>
        <BookmarkTab
          v-if="tab"
          size="sm"
          :text="tab.text"
          :label="tab.label"
          :tone-class="tab.toneClass"
          :ink="tab.ink"
        />
        <span
          v-if="eyebrow"
          class="truncate pr-7.5 text-eyebrow font-bold text-muted-foreground"
        >
          {{ eyebrow }}
        </span>
        <h3 class="line-clamp-2 pr-6 text-heading-xs font-bold leading-tight text-foreground">
          {{ title }}
        </h3>
        <p v-if="stat ?? subtitle" class="mt-auto truncate text-caption text-muted-foreground">
          {{ stat ?? subtitle }}
        </p>
      </template>
    </template>

    <!-- ── Rows layout ──────────────────────────────────────────────────── -->
    <div v-else-if="layout === 'rows'" class="flex items-center gap-3 p-2.5">
      <div class="relative size-14 shrink-0 overflow-hidden rounded-lg bg-muted">
        <FocalImage
          :src="imageUrl"
          :alt="title"
          format="square"
          :focal-point="focalPoint"
          :placeholder="placeholder"
          record
        />
      </div>

      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <div class="flex items-center gap-1.5">
          <span v-if="statusLabel" class="sr-only">{{ statusLabel }}</span>
          <span v-if="statusClass" class="size-2 shrink-0 rounded-full" :class="statusClass" />
          <h3 class="truncate text-heading-xs font-bold leading-tight text-foreground">
            {{ title }}
          </h3>
        </div>

        <p v-if="subtitle" class="truncate text-caption italic text-muted-foreground">
          {{ subtitle }}
        </p>

        <div class="mt-0.5 flex items-center gap-2 text-2xs">
          <span
            v-if="badgeText"
            class="relative shrink-0 rounded px-1.5 py-0.5 font-cinzel font-bold uppercase tracking-wider text-white"
          >
            <span class="absolute inset-0 rounded opacity-90" :class="badgeClass ?? 'bg-muted-foreground'" />
            <span class="relative">{{ badgeText }}</span>
          </span>
          <span
            v-if="location"
            class="min-w-0 truncate font-fell italic text-muted-foreground"
          >
            <IconCompassRose class="mr-1 inline h-3.5 w-3.5 -translate-y-px" />{{ location }}
          </span>
          <IconReveal
            v-if="shared"
            class="size-3 shrink-0 text-primary"
            aria-label="Shared with players"
          />
        </div>
      </div>

      <!-- Trailing chevron (inline SVG — no icon import dependency) -->
      <svg
        class="size-5 shrink-0 text-muted-foreground"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </div>

    <!-- ── Grid layout ───────────────────────────────────────────────── -->
    <template v-else>
      <div class="relative aspect-4/5 shrink-0 overflow-hidden bg-muted">
        <FocalImage
          :src="imageUrl"
          :alt="title"
          format="portrait"
          :focal-point="focalPoint"
          :placeholder="placeholder"
          record
          ai-badge="right"
        />
        <!-- The same chip as the desktop card's badge, so it becomes the same paper label. -->
        <span
          v-if="badgeText"
          class="absolute top-2 right-2 flex h-6 items-center rounded px-1.5 text-eyebrow font-bold text-white backdrop-blur-sm"
        >
          <span class="absolute inset-0 rounded opacity-50" :class="badgeClass ?? 'bg-muted-foreground'" />
          <span class="relative">{{ badgeText }}</span>
        </span>
        <span
          v-if="shared"
          class="absolute left-2 top-2 flex size-6 items-center justify-center rounded-full bg-black/60"
        >
          <IconReveal class="size-3.5 text-primary" aria-label="Shared with players" />
        </span>
      </div>

      <div class="flex flex-1 flex-col gap-0.5 p-3">
        <div class="flex items-center gap-1.5">
          <!-- Held to the name's first line; `self-start` also beats Vellum's centred row. -->
          <span v-if="statusLabel" class="sr-only">{{ statusLabel }}</span>
          <span v-if="statusClass" class="flex h-lh shrink-0 items-center self-start text-heading-xs leading-tight">
            <span class="size-2 rounded-full" :class="statusClass" />
          </span>
          <!-- Two lines are always reserved, so every card is the same height. -->
          <h3 class="line-clamp-2 min-h-[2lh] text-heading-xs font-bold leading-tight text-foreground">
            {{ title }}
          </h3>
        </div>
        <p v-if="subtitle" class="truncate text-caption italic text-muted-foreground">
          {{ subtitle }}
        </p>
      </div>
    </template>
  </component>
</template>

<script setup lang="ts">
import { RouterLink } from "vue-router";
import BookmarkTab from "@/components/common/entity/BookmarkTab.vue";
import CardLockOverlay from "@/components/common/entity/CardLockOverlay.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import type { ListLayout } from "@/composables/useListLayout";
import { useLowArt } from "@/composables/useLowArt";
import { IconCompassRose, IconReveal } from "@/lib/icons";

const {
  layout = "rows",
  imageUrl = null,
  focalPoint = null,
} = defineProps<{
  layout?: ListLayout;
  to: string;
  title: string;
  subtitle?: string;
  imageUrl?: string | null;
  focalPoint?: { x: number; y: number } | null;
  placeholder: string;
  badgeText?: string;
  /** Background utility class from an entity ramp (#742), not a colour value. */
  badgeClass?: string;
  statusClass?: string;
  /** The status in words, for those who cannot see `statusClass`'s colour. */
  statusLabel?: string;
  location?: string;
  shared?: boolean;
  /** Over quota: the lock covers the card and the link is gone. */
  locked?: boolean;
  /** Grid card's eyebrow in low art: a type or category, in spaced capitals. */
  eyebrow?: string | null;
  /** Grid card's one stat line in low art ("AC 15 · HP 110"); the subtitle stands in when absent. */
  stat?: string | null;
  /** Grid card's bookmark tab in low art (a CR, say); `BookmarkTab` props. */
  tab?: { text: string; label?: string; toneClass?: string | null; ink?: "light" | "dark" } | null;
}>();

const { lowArt } = useLowArt();
</script>
