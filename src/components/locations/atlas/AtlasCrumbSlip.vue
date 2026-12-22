<template>
  <!-- Where the table is, top centre of the free map (#1460, frames 01, 02, 07, 08 and 10). -->
  <nav data-slip class="flex max-w-full items-center gap-2 bg-card p-2" aria-label="Where this map is">
    <AppButton v-if="up" variant="subtle" size="sm" class="min-w-0 overflow-hidden whitespace-nowrap [&>span]:truncate" :icon="IconArrowUp" :label="up.name" :aria-label="`Up to ${up.name}`" @click="emit('up')" />
    <p class="min-w-0 truncate px-1 text-caption text-muted-foreground">
      <template v-if="!up">Top of the Atlas</template>
      <template v-else-if="borrowedFrom !== null">
        <template v-if="pinned"><strong class="text-foreground">{{ name }}</strong>, on {{ borrowedFrom }}'s map</template>
        <template v-else>{{ borrowedFrom }}'s map</template>
      </template>
      <template v-else><span v-for="step in trail" :key="step.id">{{ step.name }} › </span><strong class="text-foreground">{{ name }}</strong></template>
    </p>
  </nav>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconArrowUp } from "@/lib/icons";

const { up, name, trail = [], borrowedFrom = null, pinned = false } = defineProps<{
  /** The place above; null at a root. */
  up: { id: string; name: string } | null;
  name: string;
  /** The places above, farthest first. Empty while the details card says them itself. */
  trail?: ReadonlyArray<{ id: string; name: string }>;
  /** The place whose map is shown, when it is not this one's. */
  borrowedFrom?: string | null;
  /** This place is marked on that map. */
  pinned?: boolean;
}>();

const emit = defineEmits<{ up: [] }>();
</script>
