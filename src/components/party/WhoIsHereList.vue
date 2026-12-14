<template>
  <ul class="flex flex-col gap-2">
    <li v-for="row in rows" :key="row.partyMemberId" class="flex items-center gap-2">
      <HeroFace
        class="size-8"
        :name="row.name"
        :portrait-url="row.portraitUrl"
        :portrait-focal-point="row.portraitFocalPoint"
        :faded="row.faded"
        :unplayed="row.unplayed"
      />
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="truncate text-body">{{ row.name }}</span>
        <span v-if="row.playerName" class="truncate text-caption text-muted-foreground">{{ row.playerName }}</span>
      </span>
      <span class="shrink-0 text-caption" :class="row.status === 'here' ? 'text-ink-success' : 'text-muted-foreground'">{{ row.word }}</span>
    </li>
  </ul>
</template>

<script setup lang="ts">
import HeroFace from "@/components/party/HeroFace.vue";
import type { WhoIsHereRow } from "@/composables/party/useWhoIsHereRows";

const { rows } = defineProps<{ rows: WhoIsHereRow[] }>();
</script>
