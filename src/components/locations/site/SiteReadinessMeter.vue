<template>
  <!-- `inline`: the chips flow in the caller's row, beside the place's type chip (design 13, frame 06). -->
  <div :class="inline ? 'contents' : 'flex flex-wrap items-center gap-1.5'" data-testid="readiness">
    <span class="sr-only">{{ summary }}</span>
    <span
      v-for="pill in pills"
      :key="pill.key"
      class="rounded-full px-2 py-0.5 text-label"
      :class="pill.ok ? 'bg-muted text-muted-foreground' : 'bg-tone-caution/15 text-ink-caution'"
      aria-hidden="true"
    >{{ pill.label }}</span>
    <span v-if="readiness.caption" class="text-caption italic text-muted-foreground">{{ readiness.caption }}</span>
  </div>
</template>

<script setup lang="ts">
/**
 * Five chips saying what a site is missing before a session (#868; design 13 frame 06): a chip in caution tone is
 * a gap, a quiet one is done. None is a link: the map is on screen already. This reads `SiteReadiness`
 * (`lib/locations/siteReadiness.ts`) rather than deriving anything of its own, so the meter and the map editor's
 * ready check never disagree about the same site.
 */
import { computed } from "vue";
import type { SiteReadiness } from "@/lib/locations/siteReadiness";

const { readiness, inline = false } = defineProps<{ readiness: SiteReadiness; inline?: boolean }>();

const pills = computed(() => [
  { key: "mapped", label: "Mapped", ok: readiness.mapped },
  { key: "calibrated", label: "Grid", ok: readiness.calibrated },
  { key: "traced", label: "Traced", ok: readiness.traced },
  { key: "bound", label: "Bound", ok: readiness.bound },
  { key: "waysOut", label: "Ways out", ok: readiness.waysOut },
]);

const summary = computed(() => {
  const missing = pills.value.filter((p) => !p.ok).map((p) => p.label);
  if (!missing.length) return "Floor plan ready: mapped, grid, traced, bound, ways out";
  return `Floor plan missing: ${missing.join(", ")}${readiness.caption ? ` · ${readiness.caption}` : ""}`;
});
</script>
