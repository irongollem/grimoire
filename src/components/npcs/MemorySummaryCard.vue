<template>
  <!--
    The character's own account of the story so far (#1021). A model writes it when older memories are folded in;
    this is where the DM reads it and mends it, because what it says is what the character believes of everything
    older than the memories listed below. Plain text: the model is handed it as it stands.
  -->
  <section class="rounded-lg border border-border border-l-2 border-l-tone-arcane bg-card p-3" data-testid="memory-summary">
    <div class="flex items-baseline justify-between gap-3">
      <h4 class="text-label-lg font-bold text-foreground">What {{ name }} remembers of the story so far</h4>
      <span v-if="coversLabel" class="shrink-0 text-caption text-muted-foreground" data-testid="memory-summary-covers">
        Up to {{ coversLabel }}
      </span>
    </div>

    <p v-if="summary === null" class="mt-1.5 text-body italic text-muted-foreground" data-testid="memory-summary-empty">
      {{ name }} writes this once they have lived through enough. Until then every memory below reaches them as it is.
    </p>
    <template v-else-if="editable">
      <AppInput
        v-model="draft.body"
        wrap
        :maxlength="MEMORY_SUMMARY_MAX"
        class="mt-2"
        :aria-label="`What ${name} remembers of the story so far`"
        data-testid="memory-summary-body"
      />
      <AutosaveStatus :status="autosave.status.value" :error="autosave.saveError.value" paused-label="A summary cannot be empty" />
    </template>
    <p v-else class="mt-1.5 whitespace-pre-line text-body text-foreground" data-testid="memory-summary-text">{{ summary.body }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, watch } from "vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AutosaveStatus from "@/components/common/feedback/AutosaveStatus.vue";
import { useAutosave } from "@/composables/useAutosave";
import { MEMORY_SUMMARY_MAX, type MemorySummary } from "@/lib/npcs/npcMemories";

const { summary, name, editable = false, save } = defineProps<{
  /** Null until the first fold. */
  summary: MemorySummary | null;
  name: string;
  /** The DM edits it; a player who may read it (their own party member's) does not. */
  editable?: boolean;
  /** Writes the new body to the summary row. Only the body: the fold's mark is never the browser's to move. */
  save: (body: string) => Promise<void>;
}>();

const draft = reactive({ body: summary?.body ?? "" });
const autosave = useAutosave({
  draft,
  initial: () => ({ body: summary?.body ?? "" }),
  equal: (a, b) => a.body === b.body,
  save: (snapshot) => save(snapshot.body),
  // A blank summary would be refused by the database; pause rather than fail on every pause in typing.
  canSave: () => editable && summary !== null && draft.body.trim() !== "",
  delay: 1200,
  errorMessage: "Could not save the summary",
});

// A fold or another tab may rewrite the summary; take it unless the DM is mid-edit.
watch(
  () => [summary?.id, summary?.body] as const,
  () => {
    if (autosave.dirty.value || autosave.saving.value) return;
    autosave.reset();
  },
);

const coversLabel = computed(() => {
  const until = summary?.covers_until;
  return until ? new Date(until).toLocaleDateString() : null;
});
</script>
