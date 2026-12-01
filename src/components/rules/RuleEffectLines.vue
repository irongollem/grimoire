<template>
  <div class="flex flex-wrap gap-1 mt-0.5">
    <span v-for="(effect, i) in effects" :key="i" class="text-caption-sm italic text-destructive/80">
      {{ describePassive(effect) }}
    </span>
  </div>
</template>

<script setup lang="ts">
import { describePassive } from "@/components/features/mechanics/passiveKinds";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";

/** What a tracker's level does, one line each as the feature editor words it; a note reads as its own text. */
defineProps<{ effects: readonly PassiveEffect[] }>();
</script>
