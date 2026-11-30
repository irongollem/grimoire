<template>
  <div class="block">
    <span class="field-label">Armor Class</span>
    <div class="rounded-lg border border-border bg-muted/30 p-3">
      <AcBreakdownList :breakdown="breakdown" />
    </div>
    <p class="mt-1 text-caption text-muted-foreground">
      Worked out from the armor in the Body slot, a shield in the Off hand, magic items worn, what the character's class, species and
      background give, and their conditions. To change it, change those, or give the character an extra feature.
    </p>
  </div>
</template>

<script setup lang="ts">
import AcBreakdownList from "@/components/player/AcBreakdownList.vue";
import type { AcBreakdown } from "@/rules/armorClass";

/** The character's Armor Class and the lines that make it up, read only: nothing here is stored. */
defineProps<{ breakdown: AcBreakdown }>();
</script>
