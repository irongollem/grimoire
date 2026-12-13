<template>
  <div class="mx-auto flex w-full max-w-3xl flex-col gap-5">
    <!-- Action bar -->
    <div class="flex items-center justify-end gap-2">
      <!--
        Was a read-only "Shared with players" pill in the metadata row below —
        it stated the answer without letting the DM change it, so revealing a
        note meant opening the editor.
      -->
      <AudienceValueRevealControl
        :name="note.title"
        :audience="note.audience"
        :audience-members="note.audience_members"
        :book-entry="{ type: 'note', id: note.id }"
        @change="(next) => updateNote({ id: note.id, update: next })"
      />
      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-md border border-destructive px-3 py-2 text-label-lg font-semibold text-destructive hover:bg-destructive/10 transition-colors"
        @click="handleDelete"
      >
        <IconDelete class="h-3.5 w-3.5" />Delete
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-label-lg font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
        @click="router.push({ query: { ...route.query, edit: 'true' } })"
      >
        <IconEdit class="h-3.5 w-3.5" />Edit
      </button>
    </div>

    <!-- Metadata row -->
    <div class="flex flex-wrap items-center gap-2">
      <span v-if="session" class="text-label-lg font-semibold px-2 py-0.5 rounded bg-muted text-muted-foreground">
        {{ sessionLabel(session) }}
      </span>
      <span v-if="note.is_pinned" class="text-label-lg font-semibold px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
        <IconPin class="inline h-3 w-3 mr-0.5" />Pinned
      </span>
    </div>

    <!-- Tags -->
    <div v-if="note.tags?.length" class="flex flex-wrap gap-1.5">
      <span
        v-for="tag in note.tags"
        :key="tag"
        class="px-2 py-0.5 rounded-full bg-muted text-caption text-muted-foreground"
      >
        {{ tag }}
      </span>
    </div>

    <!-- A note a sitting at the AI table left can be told as a story first, then read aloud. -->
    <NoteTellSitting v-if="note.campaign_id && tableOpen":note="note" />

    <!-- Read aloud: only where there is something to read. -->
    <NoteReading v-if="hasContent(note.content) && note.campaign_id" :note="note" :can-make="tableOpen" />

    <!-- Content -->
    <div v-if="hasContent(note.content)" class="longform rounded-lg border border-border bg-card p-4">
      <RichTextViewer :content="note.content!" />
    </div>
    <p v-else class="text-body text-muted-foreground italic">No content yet.</p>
  </div>
</template>

<script setup lang="ts">
import { useTableAccess } from "@/composables/campaign/useTableAccess";
import NoteReading from "./NoteReading.vue";
import NoteTellSitting from "./NoteTellSitting.vue";
import { IconDelete, IconEdit, IconPin } from '@/lib/icons';
import { useRoute, useRouter } from "vue-router";
import { noteHomeRoute } from "@/lib/notes/noteSessions";
import { useConfirm } from "@/composables/useConfirm";
import { useDeleteNote, useUpdateNote } from "@/composables/notes/useNotes";
import AudienceValueRevealControl from "@/components/common/reveal/AudienceValueRevealControl.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import type { Note } from "@/types/notes.types";
import { useNoteSession } from "@/composables/notes/useNoteSession";
import { useAllCampaignSessions } from "@/composables/sessions/useCampaignSessions";
import { sessionLabel } from "@/lib/sessions/sessionLabel";

// The AI table and what hangs off it is released to chosen accounts only (`useTableAccess`).
const { open: tableOpen } = useTableAccess();

const props = defineProps<{ note: Note }>();

const session = useNoteSession(() => props.note.session_id);
const { data: sessionRows } = useAllCampaignSessions();
const route = useRoute();
const router = useRouter();
const { confirm } = useConfirm();
const deleteMut = useDeleteNote();
const { mutate: updateNote } = useUpdateNote();

function hasContent(content: string | null | undefined): boolean {
  if (!content) return false;
  try {
    const doc = JSON.parse(content);
    if (!Array.isArray(doc?.content) || doc.content.length === 0) return false;
    return doc.content.some(
      (n: { type: string; content?: unknown[] }) =>
        n.type !== "paragraph" || (n.content && n.content.length > 0),
    );
  } catch {
    return false;
  }
}

async function handleDelete() {
  const ok = await confirm(`Delete "${props.note.title}"? This cannot be undone.`, {
    title: "Delete Note",
    confirmLabel: "Delete",
  });
  if (!ok) return;
  router.push(noteHomeRoute(props.note.id, props.note.session_id, sessionRows.value));
  await deleteMut.mutateAsync(props.note.id);
}
</script>
