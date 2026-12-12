<template>
  <ChatRollReasons :roll="roll" />
  <div class="flex flex-wrap items-center gap-x-2">
    <p class="text-caption-sm text-muted-foreground/50">
      <span
        v-if="serverRolled && !roll.correction"
        data-testid="server-rolled-mark"
        title="Rolled by Grimoire"
        class="inline-flex items-center gap-0.5"
      >
        <IconShieldCheck class="h-3 w-3 shrink-0" aria-hidden="true" />Rolled by Grimoire<span aria-hidden="true"> · </span>
      </span>{{ timeLabel }}
    </p>
    <ChatRollCorrection
      v-if="canCorrect && messageId"
      :message-id="messageId"
      :roll="roll"
      :server-rolled="serverRolled"
    />
  </div>
  <ChatRollCorrectedNote v-if="roll.correction" :roll="roll" :correction="roll.correction" />
</template>

<script setup lang="ts">
/**
 * A roll card's last lines, the same in the hidden and the open layout: when it was rolled (and that Grimoire rolled it, unless the DM's correction now stands), the lines that decided the d20,
 * the DM's Correct this roll, and what a correction changed (#1437 t11).
 */
import { IconShieldCheck } from "@/lib/icons";
import type { RollMetadata } from "@/types/chat.types";
import ChatRollCorrectedNote from "./ChatRollCorrectedNote.vue";
import ChatRollCorrection from "./ChatRollCorrection.vue";
import ChatRollReasons from "./ChatRollReasons.vue";

const { roll, timeLabel, serverRolled = false, canCorrect = false, messageId = null } = defineProps<{
  roll: RollMetadata;
  timeLabel: string;
  serverRolled?: boolean;
  canCorrect?: boolean;
  messageId?: string | null;
}>();
</script>
