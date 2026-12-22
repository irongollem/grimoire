<template>
  <div class="flex flex-col gap-1.5">
    <AppButton
      v-for="npc in npcs"
      :key="npc.id"
      variant="menu"
      surface="muted"
      size="md"
      block
      class="border border-border"
      @click="emit('open', npc)"
    >
      <div class="flex-1 min-w-0">
        <p class="text-caption font-semibold text-foreground truncate">{{ getNpcDisplayName(npc) ?? "???" }}</p>
        <p v-if="npc.occupation || npc.race" class="text-caption text-muted-foreground italic truncate">
          {{ [npc.race, npc.occupation].filter(Boolean).join(" · ") }}
        </p>
      </div>
    </AppButton>
  </div>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { getNpcDisplayName } from "@/lib/npcDisplay";
import type { PlayerNpc } from "@/types/npc.types";

defineProps<{ npcs: PlayerNpc[] }>();
const emit = defineEmits<{ open: [npc: PlayerNpc] }>();
</script>
