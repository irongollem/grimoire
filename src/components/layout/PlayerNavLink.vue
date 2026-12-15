<!--
  One player tab, in every nav it appears in: the bottom bar, the More grid, the touch rail and the sidebar (full or folded).
  The shapes differ in layout only; what lights it, what it prefetches and what it has to say are the same everywhere.
  The `bar` shape sets no display of its own: the bar decides which tabs are pinned at which width.
-->
<template>
  <RouterLink
    v-prefetch="item.to"
    :to="item.to"
    class="transition-colors"
    :class="[SHAPES[shape].link, active ? SHAPES[shape].active : SHAPES[shape].idle]"
    :title="shape === 'glyph' ? item.label : undefined"
    :aria-label="shape === 'glyph' ? spokenLabel : undefined"
    :aria-current="active ? 'page' : undefined"
  >
    <component :is="item.icon" class="shrink-0" :class="SHAPES[shape].icon" />
    <!-- The Hearth says how much is waiting, so a claim, a rest or a handout is not missed from another page. -->
    <span
      v-if="waiting > 0"
      data-testid="waiting-count"
      class="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-destructive px-1 text-caption-sm font-bold leading-none text-destructive-foreground"
      :class="SHAPES[shape].count"
      :aria-label="`${waiting} waiting`"
    >{{ waiting }}</span>
    <EntityNewDot v-else :is-new="unread" size="sm" :class="SHAPES[shape].dot" />
    <span v-if="shape !== 'glyph'" :class="SHAPES[shape].label">{{ item.label }}</span>
  </RouterLink>
</template>

<script lang="ts">
export type PlayerNavShape = "bar" | "grid" | "rail" | "row" | "glyph";

const SHAPES: Record<PlayerNavShape, { link: string; active: string; idle: string; icon: string; count: string; dot: string; label: string }> = {
  bar: {
    link: "relative flex-col items-center justify-center gap-0.5 flex-1 py-2.5 sm:py-3",
    active: "text-primary",
    idle: "text-muted-foreground",
    icon: "h-5 w-5",
    count: "absolute top-0.5 left-1/2 ml-1",
    dot: "absolute top-1.5 left-1/2 ml-1.5",
    label: "text-label md:text-xs",
  },
  grid: {
    link: "relative flex flex-col items-center gap-1.5 rounded-xl px-1 py-3",
    active: "bg-primary/15 text-primary",
    idle: "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
    icon: "h-5 w-5",
    count: "absolute top-0.5 left-1/2 ml-1",
    dot: "absolute top-2 left-1/2 ml-2",
    label: "text-label md:text-xs text-center leading-tight",
  },
  rail: {
    link: "relative flex w-full h-15.5 flex-col items-center justify-center gap-0.5",
    active: "bg-primary/15 text-primary font-bold",
    idle: "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
    icon: "h-6 w-6",
    count: "absolute top-0.5 left-1/2 ml-1.5",
    dot: "absolute top-2 left-1/2 ml-2.5",
    label: "text-label text-center leading-tight",
  },
  // Shaped like the DM sidebar's `NavItem`.
  row: {
    link: "flex items-center gap-3 rounded-md px-3 py-2.5 text-body duration-150",
    active: "nav-link-active",
    idle: "text-muted-foreground hover:text-foreground hover:bg-muted",
    icon: "h-5 w-5",
    // Drawn before the label in the markup, and moved to the far end of the row.
    count: "order-last ml-auto",
    dot: "order-last ml-auto",
    label: "",
  },
  glyph: {
    link: "relative flex h-11 w-11 items-center justify-center rounded-md",
    active: "bg-primary/15 text-primary",
    idle: "text-muted-foreground hover:bg-muted hover:text-foreground",
    icon: "h-5 w-5",
    count: "absolute top-0 right-0",
    dot: "absolute top-2 right-2",
    label: "",
  },
};
</script>

<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import EntityNewDot from "@/components/common/entity/EntityNewDot.vue";
import { usePrefetchOnIntent } from "@/composables/usePrefetchOnIntent";
import { isNavItemActive, type PlayerNavItem } from "@/lib/playerNav";

const { item, shape, count = 0, unread = false } = defineProps<{
  item: PlayerNavItem;
  shape: PlayerNavShape;
  /** How much is waiting on the Hearth (`useHearthWaiting`), computed once by the nav; only the Hearth shows it. */
  count?: number;
  /** Something new in this section (`usePlayerUnread`). */
  unread?: boolean;
}>();

const vPrefetch = usePrefetchOnIntent();
const route = useRoute();

const active = computed(() => isNavItemActive(item.to, route.path));
/** The count replaces the plain dot, on the Hearth alone. */
const waiting = computed(() => (item.id === "hearth" ? count : 0));
/** A glyph alone has no text, and its name has to carry the mark drawn on it. */
const spokenLabel = computed(() => {
  if (waiting.value > 0) return `${item.label}, ${waiting.value} waiting`;
  return unread ? `${item.label}, new` : item.label;
});
</script>
