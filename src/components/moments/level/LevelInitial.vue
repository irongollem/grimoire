<template>
  <!-- The level as an illuminated initial (#1299, frames Level and LevelDialog): a red field, gilt rules and leaves.
       Drawn in the SVG's own units; the size is the caller's. -->
  <svg viewBox="0 0 280 280" fill="none" aria-hidden="true" class="[color:var(--primary-fill,var(--primary))]" data-testid="level-number">
    <rect x="20" y="20" width="240" height="240" class="fill-[var(--live,var(--destructive))]" />
    <g stroke="currentColor">
      <rect x="30" y="30" width="220" height="220" stroke-width="2" />
      <rect x="38" y="38" width="204" height="204" stroke-width="1" />
    </g>
    <g v-for="turn in [0, 90, 180, 270]" :key="turn" :transform="`rotate(${turn} 140 140)`" stroke="currentColor" stroke-width="2">
      <path d="M44 44c30 4 46 20 50 50M44 44c4 30 20 46 50 50M44 60c16 2 26 10 30 24M60 44c2 16 10 26 24 30" />
      <circle cx="98" cy="98" r="4" fill="currentColor" />
      <path d="M10 140c14-6 22-6 28 0-6 6-14 6-28 0z" fill="currentColor" />
    </g>
    <text x="140" y="140" text-anchor="middle" dominant-baseline="central" font-size="124" font-weight="700" class="font-cinzel" fill="#f2ece0">{{ level }}</text>
  </svg>
</template>

<script setup lang="ts">
defineProps<{ level: number }>();
</script>
