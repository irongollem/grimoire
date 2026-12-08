<template>
  <AppModal :open="open" size="lg" @close="onClose">
    <ModalHeader
      title="Refine picture"
      subtitle="Say what to change. Everything else stays as it is."
      :icon="IconBrush"
      tone="primary"
      closeable
      @close="onClose"
    />

    <div class="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">
      <BrushMaskCanvas
        ref="canvas"
        :src="pictureUrl"
        viewport-label="The picture. Paint over the part to change, or leave it unpainted to let the change go anywhere; scroll to move, pinch or Ctrl and scroll to zoom."
        viewport-class="h-[45vh]"
        :busy="isRefining"
        @loaded="naturalSize = $event"
      />
      <p class="text-caption text-muted-foreground">
        Painting is optional: paint where the change goes to keep the rest exactly.
      </p>

      <label class="block">
        <span class="mb-1.5 block text-eyebrow text-muted-foreground">What should change?</span>
        <AppInput
          v-model="instruction"
          block
          :maxlength="MAX_INSTRUCTION_LENGTH"
          placeholder="make the cloak green"
          :disabled="isRefining"
          @keydown.enter="onEnter"
        />
      </label>

      <p v-if="isWorking" class="text-center text-caption italic text-muted-foreground">{{ currentLoadingQuote }}</p>
      <p v-if="error" class="text-caption text-destructive" role="alert">{{ error }}</p>
    </div>

    <div class="flex shrink-0 justify-end gap-2 px-5 pb-5 pt-2">
      <AppButton variant="ghost" size="sm" label="Cancel" :disabled="isRefining" @click="onClose" />
      <AppButton
        variant="primary"
        size="sm"
        :label="`Refine · ${cost} credits`"
        :loading="isRefining"
        :disabled="!canRefine"
        @click="run"
      />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import BrushMaskCanvas from "@/components/common/media/BrushMaskCanvas.vue";
import { IconBrush } from "@/lib/icons";
import type { BucketId } from "@/lib/storage";
import { currentLoadingQuote } from "@/ai/aiGenerationState";
import { MAX_INSTRUCTION_LENGTH, useRefinePicture, useRefinePictureCost } from "@/ai/useRefinePicture";
import { useOutOfCredits } from "@/composables/ai/useOutOfCredits";
import { nearestAiSize } from "@/scriptorium/illuminator/lib/aiPicture";

/**
 * Refine a picture (#278): the DM says what to change, optionally paints where, and the picture comes back with
 * only that change. Hands the stored result to the caller, which decides what a refined picture replaces.
 */
const { open, pictureUrl, bucket, folderPrefix, aiKind, targetId } = defineProps<{
  open: boolean;
  pictureUrl: string;
  bucket: BucketId;
  folderPrefix?: string;
  aiKind?: string;
  targetId?: string | null;
}>();

const emit = defineEmits<{
  close: [];
  refined: [url: string];
}>();

const canvas = ref<InstanceType<typeof BrushMaskCanvas> | null>(null);
const instruction = ref("");
const naturalSize = ref<{ width: number; height: number } | null>(null);

const { isRefining, isWorking, error, refine } = useRefinePicture();
const { costFor } = useRefinePictureCost();
const { requireCredits } = useOutOfCredits();

const cost = computed(() => costFor(naturalSize.value ? nearestAiSize(naturalSize.value.width, naturalSize.value.height) : "1024x1024"));
const canRefine = computed(() => instruction.value.trim().length > 0 && !isRefining.value && !!naturalSize.value);

// A different picture, or a closed dialog, is a different job: the old words and the old error do not carry over.
// The painted area cannot carry over either, because the modal unmounts its canvas on close; keeping the words
// without the paint would send them unmasked, to a picture the DM had limited.
watch([() => open, () => pictureUrl], () => {
  instruction.value = "";
  error.value = null;
  naturalSize.value = null;
});

function onClose() {
  if (isRefining.value) return;
  emit("close");
}

// Enter that confirms an IME candidate (Japanese, Chinese, Korean input) is not a request to spend credits.
function onEnter(event: KeyboardEvent) {
  if (event.isComposing) return;
  event.preventDefault();
  void run();
}

async function run() {
  if (!canRefine.value) return;
  if (!requireCredits(cost.value)) return;
  const url = await refine({
    pictureUrl,
    instruction: instruction.value,
    brush: canvas.value?.selection() ?? null,
    bucket,
    folderPrefix,
    aiKind,
    targetId,
  });
  if (!url) return;
  emit("refined", url);
  emit("close");
}
</script>
