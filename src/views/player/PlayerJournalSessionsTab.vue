<template>
  <ListSkeleton v-if="isLoading || loadingRecaps" variant="stack" />
  <div v-else-if="!chronicle.length" class="text-center py-12">
    <IconCalendarDays class="h-10 w-10 text-muted-foreground/40 mx-auto mb-3" />
    <p class="font-fell text-muted-foreground italic">Your DM has not shared a session write-up yet.</p>
  </div>
  <section v-else aria-label="Sessions" class="space-y-2" data-testid="journal-sessions">
    <JournalCard
      v-for="note in chronicle"
      :id="`chronicle-${note.id}`"
      :key="note.id"
      color="#3b82f6"
      :icon="IconCalendarDays"
      :category-label="sessionNameOf(note.session_id) ?? 'Session'"
      :title="note.title"
      :date="worldDay(note)"
      :expanded="openNoteId === note.id"
      @toggle="toggleNote(note.id)"
    >
      <template #meta>
        <EntityNewDot :is-new="isNoteNew(note.id)" title="New" />
        <AiGeneratedBadge variant="line" :provenance="note.ai_provenance" />
      </template>
      <div class="px-4 py-4">
        <NoteReading :note="note" class="mb-3" />
        <RichTextViewer :content="note.content ?? ''" />
        <TagChips :tags="note.tags ?? []" class="mt-3" />
      </div>
    </JournalCard>
  </section>
</template>

<script setup lang="ts">
/**
 * The Sessions tab of the player journal: the Chronicle, the DM's shared session recaps, newest session
 * first. A session note is canon (canon.md, "Session notes are canon"), and the Chronicle sat at the foot of The World
 * under the premise, truths and lore until 12 Dec 2026, where players never scrolled to it: having always read
 * session notes under DM Notes, they reported them gone. "What happened last time?" is what a player opens the journal
 * for, so it has a tab of its own. The read is the same RPC DM Notes uses, so secret blocks never arrive and a DM
 * playing a member sees exactly that member's notes.
 */
import { computed, ref } from "vue";
import TagChips from "@/components/common/TagChips.vue";
import AiGeneratedBadge from "@/components/common/ai/AiGeneratedBadge.vue";
import NoteReading from "@/components/notes/NoteReading.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import EntityNewDot from "@/components/common/entity/EntityNewDot.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import JournalCard from "@/components/player/JournalCard.vue";
import { IconCalendarDays } from "@/lib/icons";
import { chronicleNotes, sessionOf } from "@/lib/notes/noteSessions";
import { sessionLabel } from "@/lib/sessions/sessionLabel";
import { usePlayerVisibleNotes } from "@/composables/notes/useNotes";
import { usePlayerSessions } from "@/composables/sessions/usePlayerSessions";
import { usePlayerRecapNoteIds } from "@/composables/sessions/useRecapNote";
import { useCalendarStore } from "@/stores/calendar";
import { useMarkRead } from "@/composables/player/useReadItems";
import { useIsUnread } from "@/composables/player/useMyUnread";
import type { Note } from "@/types/notes.types";

const { data: notesRaw, isLoading } = usePlayerVisibleNotes();
const { data: sessions } = usePlayerSessions();
const calendar = useCalendarStore();
const { recapIds, isLoading: loadingRecaps } = usePlayerRecapNoteIds();
const chronicle = computed(() => (recapIds.value ? chronicleNotes(notesRaw.value ?? [], recapIds.value, sessions.value) : []));

const isNoteNew = useIsUnread("note");
const { mutate: markRead } = useMarkRead();
const openNoteId = ref<string | null>(null);
function toggleNote(id: string) {
  if (openNoteId.value !== id) markRead({ entityType: "note", entityId: id });
  openNoteId.value = openNoteId.value === id ? null : id;
}

function sessionNameOf(sessionId: string | null): string | null {
  const session = sessionOf(sessions.value, sessionId);
  return session ? sessionLabel(session) : null;
}
/** The session's day in the world, when the note has one. */
function worldDay(note: Note): string {
  if (note.session_start_year === null) return "";
  return calendar.adapter.formatDate(note.session_start_year, note.session_start_month, note.session_start_day, null);
}
</script>
