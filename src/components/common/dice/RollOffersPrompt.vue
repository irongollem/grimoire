<template>
  <AppModal
    :open="open"
    size="sm"
    labelled-by="roll-offers-title"
    :backdrop-dismiss="false"
    @close="cancel"
  >
    <div class="shrink-0 px-5 pt-5 pb-3">
      <h2 id="roll-offers-title" class="text-heading-sm font-bold text-foreground">
        {{ pending?.label }}
      </h2>
      <p class="mt-1 text-body text-muted-foreground leading-snug">Tick what applies, then roll.</p>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-3">
      <RollPromptNotes v-if="pending" v-model:accepted="accepted" :reasons="pending.reasons" :offers="pending.offers" />
    </div>

    <div class="flex shrink-0 justify-end gap-2 px-5 pb-5 pt-2">
      <AppButton variant="subtle" size="sm" label="Cancel" @click="cancel" />
      <AppButton variant="primary" size="sm" label="Roll" @click="roll" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
/**
 * The digital roll's prompt, shown only when the roll has offers to tick
 * ("apply when known, offer otherwise", #911); a digital roll with none stays
 * immediate. `backdropDismiss: false` for the same reason as the physical
 * prompt: the app is waiting on this roll. Escape cancels, resolving null.
 */
import { computed, ref, watch } from "vue";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import RollPromptNotes from "./RollPromptNotes.vue";

const { pending, answerRollPrompt } = usePromptedRoll();
const open = computed(() => pending.value !== null && !pending.value.physical);
const accepted = ref<string[]>([]);

// A new prompt starts with nothing ticked, whatever the last one left.
watch(pending, () => {
  accepted.value = [];
});

function roll() {
  answerRollPrompt({ accepted: [...accepted.value] });
}

function cancel() {
  answerRollPrompt(null);
}
</script>
