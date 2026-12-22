<template>
  <!-- Place all, before anything is written (#1460, frame 11): what the ghosts on the map are, Accept or Cancel. -->
  <section data-slip class="flex max-h-60 max-w-full min-w-0 flex-col gap-2 overflow-y-auto bg-card px-4 py-3" aria-label="Place all">
    <p class="text-body text-foreground">
      <strong>Placing {{ ghosts }} of {{ total }}.</strong>
      <!-- Frame 30 (phone): "Placing 5 of 5. Drag any to move it." The matched-building sentence is for lg and up. -->
      <span class="hidden lg:inline">
        <template v-if="matched">{{ " " }}{{ matched }} matched a drawn building by name (marked on it); {{ ghosts - matched }} are spread inside {{ placeName }}.</template>
        <template v-else>{{ " " }}{{ ghosts }} are spread inside {{ placeName }}.</template>
      </span>
      {{ " " }}
      Drag any to move it.
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <AppButton variant="primary" size="sm" :label="`Accept ${ghosts}`" :disabled="!ghosts" @click="emit('accept')" />
      <AppButton variant="subtle" size="sm" label="Cancel" @click="emit('cancel')" />
      <template v-if="leftOver.length">
        <span class="text-label-lg text-muted-foreground">Left over:</span>
        <span v-for="item in leftOver" :key="item.id" class="rounded-sm border border-dashed border-border px-2 py-1 text-caption text-foreground">
          {{ item.name }} ({{ item.reason }})
        </span>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import type { LeftOver } from "@/lib/locations/placeAll";

const { ghosts, matched, leftOver, placeName } = defineProps<{
  /** How many pins Accept would write. */
  ghosts: number;
  /** Of those, how many sit on a drawn building. */
  matched: number;
  leftOver: readonly LeftOver[];
  placeName: string;
}>();
const total = computed(() => ghosts + leftOver.length);
const emit = defineEmits<{ accept: []; cancel: [] }>();
</script>
