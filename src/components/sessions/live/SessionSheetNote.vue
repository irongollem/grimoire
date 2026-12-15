<template>
  <p v-if="isError" class="text-caption text-destructive">The session's note could not be loaded.</p>
  <ListSkeleton v-else-if="!notes" variant="text" />
  <p v-else-if="openInEditor" class="text-caption text-muted-foreground">
    This session's note is already open in the editor behind this sheet. Write it there.
  </p>
  <div v-else-if="legacy" class="flex flex-col items-start gap-2">
    <p class="text-caption text-muted-foreground">This session's note is in an older format.</p>
    <AppButton :to="`/notes/${note?.id}`" variant="outline" size="sm" label="Open the note" />
  </div>
  <SessionSheetNoteEditor v-else ref="editor" :session="session" :note="note" />
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import SessionSheetNoteEditor from "@/components/sessions/live/SessionSheetNoteEditor.vue";
import { useNotes } from "@/composables/notes/useNotes";
import { useAllCampaignSessions } from "@/composables/sessions/useCampaignSessions";
import { isEditorDocument } from "@/lib/sessions/sessionNoteDraft";
import type { CampaignSession } from "@/types/session.types";

const { session } = defineProps<{ session: CampaignSession }>();

const route = useRoute();
const { data: notes, isError } = useNotes();
const { data: rows } = useAllCampaignSessions();
// The live session's own copy of the row can trail the log by a ring; the log is what a claim refreshes.
const recapId = computed(() => {
  const row = rows.value?.find((r) => r.id === session.id);
  return row ? row.recap_note_id : session.recap_note_id;
});
const note = computed(() => (notes.value ?? []).find((n) => n.id === recapId.value) ?? null);
const legacy = computed(() => note.value !== null && !isEditorDocument(note.value.content));
// Two autosaving editors on one note would overwrite each other.
const openInEditor = computed(
  () =>
    // The note page only edits under `?edit=true`; reading it there is no reason to refuse the box.
    (route.name === "note-detail" && route.query.edit === "true" && note.value !== null && route.params.id === note.value.id) ||
    (route.name === "note-new" && route.query.session === session.id),
);

const editor = ref<InstanceType<typeof SessionSheetNoteEditor> | null>(null);

defineExpose({
  /** Write what is in the box. `noteId`: the session's note, null for none, undefined when it is unknown. */
  async flush(): Promise<{ saved: boolean; noteId: string | null | undefined }> {
    if (editor.value) return editor.value.flush();
    return { saved: true, noteId: notes.value ? (note.value?.id ?? null) : undefined };
  },
});
</script>
