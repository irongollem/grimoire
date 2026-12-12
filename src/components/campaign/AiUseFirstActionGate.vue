<template>
  <AiNoticeDialog v-if="mounted" v-model="open" kind="ai_use" mode="first-use" @confirm="confirm" @cancel="cancel" />
</template>

<script setup lang="ts">
/**
 * Renders the AI-use notice that `useAiUseGate().ensureAiNotice()` asks before a DM's first AI
 * action (#1437 l5). Mounted in both shells, like `LikenessNoticeGate`, because a DM playing a
 * character at the AI table is in the player shell when their first turn is sent; a gate with no
 * mount would leave that turn waiting forever.
 *
 * Continue records the acknowledgement (inside AiNoticeDialog) and lets the action go ahead; Not now,
 * the cross and Escape drop it, and the next action asks again.
 */
import AiNoticeDialog from "@/components/campaign/AiNoticeDialog.vue";
import { useLazyMount } from "@/composables/useLazyMount";
import { useAiUseGate } from "@/composables/ai/useAiUseGate";

const { open, confirm, cancel } = useAiUseGate();
const mounted = useLazyMount(open);
</script>
