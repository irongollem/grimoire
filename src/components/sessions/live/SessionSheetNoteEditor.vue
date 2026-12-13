<template>
  <div class="flex flex-col gap-2">
    <RichTextEditor
      :key="revision"
      v-model="draft.content"
      toolbar="focus"
      size="sm"
      placeholder="Jot something down. It saves itself."
    />
    <AutosaveStatus :status="status" :error="saveError" />
  </div>
</template>

<script setup lang="ts">
import { reactive, ref, watch } from "vue";
import AutosaveStatus from "@/components/common/feedback/AutosaveStatus.vue";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import { isBlankNote } from "@/composables/notes/useMyEntityNote";
import { useCreateNote, useUpdateNote } from "@/composables/notes/useNotes";
import { useAutosave } from "@/composables/useAutosave";
import { newSessionNote } from "@/lib/sessions/sessionNoteDraft";
import type { Note } from "@/types/notes.types";
import type { CampaignSession } from "@/types/session.types";

/**
 * The session's own note, saving itself. The row is created on the first real
 * input, so opening the sheet writes nothing.
 */
const { session, note } = defineProps<{
  session: CampaignSession;
  /** The session's note as last read; the editor only mounts once that read has settled. */
  note: Note | null;
}>();

interface Draft {
  content: string | null;
  /** Null until the first save creates the note. */
  noteId: string | null;
}

const createMut = useCreateNote();
const updateMut = useUpdateNote();

const fromRow = (row: Note | null): Draft => ({ content: row?.content ?? null, noteId: row?.id ?? null });
const draft = reactive<Draft>(fromRow(note));

async function save(snapshot: Draft) {
  const content = snapshot.content ?? "";
  // A note made elsewhere since this box opened is still the session's one note.
  const id = snapshot.noteId ?? note?.id;
  if (id) {
    await updateMut.mutateAsync({ id, update: { content } });
    return;
  }
  const created = await createMut.mutateAsync(newSessionNote(session, content));
  // The next save updates this note even before the refetch brings it back.
  if (!draft.noteId) draft.noteId = created.id;
}

const { status, saveError, dirty, saving, saveNow, reset } = useAutosave({
  draft,
  initial: () => fromRow(note),
  equal: (a, b) => a.content === b.content || (isBlankNote(a.content) && isBlankNote(b.content)),
  save,
  canSave: () => draft.noteId !== null || !isBlankNote(draft.content),
  errorMessage: "Could not save the note",
});

// The editor reads its value once and then only emits, so text replaced from
// here needs a new editor: bump the key when the saved copy differs from ours.
const revision = ref(0);
watch(
  () => note,
  (row) => {
    if (dirty.value || saving.value || !row) return;
    const next = fromRow(row);
    const replaced = next.content !== draft.content;
    reset(next);
    if (replaced) revision.value++;
  },
);

defineExpose({
  async flush() {
    await saveNow();
    return { saved: !saveError.value, noteId: draft.noteId ?? note?.id ?? null };
  },
});
</script>
