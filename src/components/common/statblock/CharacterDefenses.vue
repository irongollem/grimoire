<template>
  <div v-if="lines.length > 0" data-defenses class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
    <span class="text-label text-muted-foreground">Defenses</span>
    <span v-for="line in lines" :key="line.level" class="flex flex-wrap items-baseline gap-x-1.5" :data-defense-line="line.level">
      <span class="text-caption text-muted-foreground">{{ line.label }}</span>
      <span class="text-caption text-foreground">
        <template v-for="(item, i) in line.items" :key="item.text">
          <span :title="`From ${item.sources.join(', ')}`" data-defense-item>{{ item.text }}</span><template v-if="i < line.items.length - 1">, </template>
        </template>
      </span>
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { defenseLines, type DefenseGrant } from "@/rules/fight/creatureDefenses";

/**
 * What a character resists, is immune to and is vulnerable to, one compact line (#911 wave 6): the sheet's header and the runner's
 * character panel both draw it from `creatureDefenses`, so they read the same as the roll does. Each item's title names what gives
 * it. A character with none draws nothing.
 */
const { grants } = defineProps<{ grants: readonly DefenseGrant[] }>();
const lines = computed(() => defenseLines(grants));
</script>
