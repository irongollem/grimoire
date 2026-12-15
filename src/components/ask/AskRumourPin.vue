<template>
  <div v-if="boards.length > 1" class="flex flex-col items-start gap-1" data-testid="ask-rumour-pin">
    <div class="flex flex-wrap items-center gap-2">
      <AppSelect v-model="boardId" aria-label="Notice board" :disabled="phase === 'running'" data-testid="ask-rumour-board">
        <option v-for="b in boards" :key="b.id" :value="b.id">{{ b.name }}</option>
      </AppSelect>
      <AppButton
        variant="outline"
        size="sm"
        :icon="phase === 'done' ? IconCheck : undefined"
        :class="{ 'min-h-11': isMobile }"
        :loading="phase === 'running'"
        :disabled="disabled || phase === 'running' || phase === 'done' || text.trim() === ''"
        :label="phase === 'done' ? 'Pinned' : 'Pin to a notice board'"
        data-testid="ask-rumour-pin-button"
        @click="pin"
      />
    </div>
    <p v-if="error" class="text-caption text-destructive" role="alert" data-testid="ask-rumour-pin-error">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
/**
 * "Pin to a notice board" on a rolled rumour when the campaign has several boards (#1449 round 4a): the roller's own
 * Pin button only offers itself when there is exactly one board, so with several the card asks which. It pins a draft
 * (`useRumourPin().pinRumour`: off the board until the DM puts it up). The boards are read when the card is drawn, under
 * the notice boards' own query key. A new rumour (the text changed) may be pinned again; a failure says why and may be pressed again.
 */
import { ref, watch } from "vue";
import { useRumourPin } from "@/ai/ask/rollers/useRumourPin";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { useIsMobile } from "@/composables/useBreakpoint";
import { IconCheck } from "@/lib/icons";
import type { NoticeBoard } from "@/types/noticeBoard.types";

const { text, disabled = false } = defineProps<{ text: string; disabled?: boolean }>();

const isMobile = useIsMobile();
const { loadBoards, pinRumour } = useRumourPin();
const boards = ref<NoticeBoard[]>([]);
const boardId = ref("");
const phase = ref<"idle" | "running" | "done">("idle");
const error = ref("");

void loadBoards().then((all) => {
  boards.value = all;
  boardId.value = all[0]?.id ?? "";
});

// A different rumour is a different thing to pin.
watch(() => text, () => { phase.value = "idle"; error.value = ""; });

async function pin() {
  if (phase.value !== "idle" || boardId.value === "") return;
  phase.value = "running";
  error.value = "";
  const result = await pinRumour(boardId.value, text);
  phase.value = result.ok ? "done" : "idle";
  if (!result.ok) error.value = result.error ?? "The rumour could not be pinned.";
}
</script>
