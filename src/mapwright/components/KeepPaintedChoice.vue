<template>
  <AppModal
    :open="why !== null"
    size="md"
    role="alertdialog"
    labelled-by="keep-painted-title"
    :backdrop-dismiss="false"
    @close="answer(null)"
  >
    <div class="flex flex-col gap-3 overflow-y-auto p-5">
      <h2 id="keep-painted-title" class="text-heading-sm font-bold text-foreground">This map has a painting</h2>
      <template v-if="why === 'changed'">
        <p class="text-body">The plan has changed since it was painted.</p>
        <p class="text-caption text-muted-foreground">
          A kept painting is marked as older than the plan. If you use the drawn map, the painting goes. It was paid for.
        </p>
      </template>
      <p v-else class="text-body">
        The map's frame has moved, so its pins cannot sit on the painting. Keep the drawn map? The painting goes. It was paid for.
      </p>
      <div class="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <AppButton variant="ghost" size="md" label="Cancel" @click="answer(null)" />
        <AppButton variant="outline" size="md" label="Use the drawn map" @click="answer('drawn')" />
        <AppButton v-if="why === 'changed'" variant="primary" size="md" label="Keep the painting" @click="answer('painting')" />
      </div>
    </div>
  </AppModal>
</template>

<script setup lang="ts">
/** Keep's question about a painted place (#1456, M3d), asked as a promise: `KeepRequest.painted`. */
import { onBeforeUnmount, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";

type Why = "moved" | "changed";
type Answer = "painting" | "drawn" | null;

const why = ref<Why | null>(null);
let resolve: ((answer: Answer) => void) | null = null;

function answer(given: Answer) {
  why.value = null;
  resolve?.(given);
  resolve = null;
}

function ask(next: Why): Promise<Answer> {
  answer(null);
  why.value = next;
  return new Promise((done) => (resolve = done));
}

// An unanswered question would leave Keep busy for ever.
onBeforeUnmount(() => answer(null));

defineExpose({ ask });
</script>
