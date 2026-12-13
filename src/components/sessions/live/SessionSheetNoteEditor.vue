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

<script lang="ts">
/**
 * Creates on their way, by session. Outlives the editor: closing and reopening the sheet while the first save is in
 * flight must find that note, not make a second.
 */
const creating = new Map<string, Promise<unknown>>();
</script>

<script setup lang="ts">
import { reactive, ref, watch } from "vue";
import AutosaveStatus from "@/components/common/feedback/AutosaveStatus.vue";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import { isBlankNote } from "@/composables/notes/useMyEntityNote";
import { useUpdateNote } from "@/composables/notes/useNotes";
import { useStartRecapNote } from "@/composables/sessions/useRecapNote";
import { useAutosave } from "@/composables/useAutosave";
import { fetchRecapNote } from "@/lib/sessions/recapNote";
import { appendDocument } from "@/lib/sessions/sessionNoteDraft";
import type { Note } from "@/types/notes.types";
import type { CampaignSession } from "@/types/session.types";

/**
 * The session's own note, saving itself. The row is created on the first real
 * input, so opening the sheet writes nothing. Words typed into a box that had no
 * note are never written over one that turns up: they are added to its end.
 */
const { session, note } = defineProps<{
  session: CampaignSession;
  /** The session's note as last read; the editor only mounts once that read has settled. */
  note: Note | null;
}>();

interface Draft {
  content: string | null;
  /** Null until this box belongs to a note. */
  noteId: string | null;
}

const startRecap = useStartRecapNote();
const updateMut = useUpdateNote();

const fromRow = (row: Note | null): Draft => ({ content: row?.content ?? null, noteId: row?.id ?? null });
const draft = reactive<Draft>(fromRow(note));

// The editor reads its value once and then only emits, so text replaced from
// here needs a new editor: bump the key when the text differs from what it shows.
const revision = ref(0);

/** Take over a note this box did not start from, putting the words typed here at its end. */
function joinTo(row: Note) {
  if (isBlankNote(draft.content)) draft.content = row.content;
  else {
    const merged = appendDocument(row.content, draft.content ?? "");
    if (merged === null) throw new Error("This session's note is in an older format. Open it to add these words.");
    draft.content = merged;
  }
  draft.noteId = row.id;
  revision.value++;
}

/** The note was deleted under us: the row the update asked for is not there. */
const isGone = (error: unknown) => (error as { code?: string } | null)?.code === "PGRST116";

async function save(snapshot: Draft) {
  if (snapshot.noteId) {
    try {
      await updateMut.mutateAsync({ id: snapshot.noteId, update: { content: snapshot.content ?? "" } });
      return;
    } catch (error) {
      if (!isGone(error)) throw error;
      draft.noteId = null;
    }
  }
  // A create still on its way (from an editor closed a moment ago) is waited for, then found by the session.
  await creating.get(session.id)?.catch(() => null);
  const existing = await fetchRecapNote(session.id);
  if (existing) {
    // The watcher may have joined it while we were asking.
    if (!draft.noteId) joinTo(existing);
    await updateMut.mutateAsync({ id: draft.noteId ?? existing.id, update: { content: draft.content ?? "" } });
    return;
  }
  const request = startRecap(session, () => draft.content ?? "");
  creating.set(session.id, request);
  try {
    const started = await request;
    // Another note was named first and these words went to its end: the box shows that note now.
    if (started.winner) joinTo(started.winner);
    else draft.noteId = started.id;
  } finally {
    creating.delete(session.id);
  }
}

const { status, saveError, dirty, saving, saveNow, reset } = useAutosave({
  draft,
  initial: () => fromRow(note),
  equal: (a, b) => a.content === b.content || (isBlankNote(a.content) && isBlankNote(b.content)),
  save,
  canSave: () => draft.noteId !== null || !isBlankNote(draft.content),
  errorMessage: "Could not save the note",
});

watch(
  () => note,
  (row, before) => {
    // A save under way settles this itself, and the row arriving may be its own.
    if (saving.value) return;
    if (!row) {
      if (!before || draft.noteId !== before.id) return;
      // Deleted elsewhere. Unsaved words go into a new note; a saved box empties.
      if (dirty.value) draft.noteId = null;
      else {
        reset(fromRow(null));
        revision.value++;
      }
      return;
    }
    if (dirty.value) {
      if (draft.noteId === null && !isBlankNote(row.content)) joinTo(row);
      return;
    }
    const next = fromRow(row);
    const replaced = next.content !== draft.content;
    reset(next);
    if (replaced) revision.value++;
  },
);

defineExpose({
  async flush() {
    await saveNow();
    return { saved: !saveError.value, noteId: draft.noteId };
  },
});
</script>
