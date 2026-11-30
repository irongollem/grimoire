<template>
  <QuestCanonBlock v-if="isRealDm" :quest-id="questId" :campaign-id="campaignId" />
</template>

<script setup lang="ts">
/**
 * "The canon behind this quest" (#1255 item 12), for the DM only. The canon tables are DM-only reads, so in the player
 * lens, or a DM playing a character at the table, the block is not mounted and none of its reads run: the gate is here and
 * the reads are in the block it guards.
 */
import { computed } from "vue";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";
import QuestCanonBlock from "./QuestCanonBlock.vue";

defineProps<{ questId: string; campaignId: string }>();

const auth = useAuthStore();
const tableUi = useTableUiStore();
const isRealDm = computed(() => auth.isDM && !tableUi.playingAs);
</script>
