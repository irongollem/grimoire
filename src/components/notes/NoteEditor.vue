<template>
  <div class="flex flex-col gap-4">
    <!-- Top bar -->
    <div class="flex flex-wrap items-center gap-2">
      <label class="flex-1 min-w-48">
        <span class="sr-only">Note title</span>
        <AppInput
          v-model="draft.title"
          tone="card"
          size="heading"
          placeholder="Note title…"
        />
      </label>

      <!-- Which session this records: a note linked to one is that session's chronicle entry -->
      <NoteSessionPicker
        v-model="draft.sessionId"
        :own-note-id="props.note?.id ?? null"
      />

      <!-- Pin toggle -->
      <AppButton
        variant="subtle"
        size="icon-sm"
        :active="draft.isPinned"
        :icon="IconPin"
        :class="draft.isPinned ? '' : 'bg-card'"
        :tooltip="draft.isPinned ? 'Unpin note' : 'Pin note'"
        @click="draft.isPinned = !draft.isPinned"
      />

      <!-- Reveal to players -->
      <AudienceValueRevealControl
        :name="draft.title"
        :audience="draft.audience"
        :audience-members="draft.audienceMembers"
        :book-entry="note ? { type: 'note', id: note.id } : undefined"
        @change="(next) => Object.assign(draft, { audience: next.audience, audienceMembers: next.audience_members })"
      />

      <AppButton
        :disabled="saving || !draft.title.trim()"
        variant="primary"
        size="md"
        :icon="IconSave"
        :label="saving ? 'Saving…' : props.note ? 'Save' : 'Create'"
        @click="save"
      />

      <AppButton
        v-if="props.note"
        :disabled="deleting"
        variant="destructive"
        size="md"
        :icon="IconDelete"
        label="Delete"
        @click="remove"
      />
    </div>

    <!-- Tags -->
    <TagInput v-model="draft.tags" />

    <!-- ── Session date fields ──────────────────────────────────────────────── -->
    <NoteSessionDatesPanel
      v-if="draft.sessionId !== null"
      v-model="draft.sessionDates"
      :is-new-note="!props.note"
      :linked-calendar-event-id="props.note?.linked_calendar_event_id ?? null"
    />

    <DraftConflictNotice :fields="conflictLabels" :on-discard="reset" />

    <p v-if="saveError" class="text-destructive text-body">
      {{ saveError }}
    </p>

    <!-- Tiptap editor -->
    <RichTextEditor
      ref="rteRef"
      v-model="draft.body"
      allow-secrets
      size="lg"
      placeholder="Write your note here…"
      allow-upload
      allow-calendar-events
      :entity-mention-items="entityMentionItems"
      :ai-context="`${draft.sessionId !== null ? 'session ' : ''}note${draft.title ? ` — ${draft.title}` : ''}`"
      @insert-calendar-event="showEventModal = true"
      @illustration-click="onIllustrationClick"
    >
      <template #toolbar-end>
        <div class="w-px h-5 bg-border mx-0.5" />
        <AppButton
          v-if="showWriteChronicle"
          variant="ghost"
          size="icon-xs"
          :icon="IconNote"
          class="hover:bg-accent"
          tooltip="Write Chronicle"
          @click="openChroniclerWrite"
        />
        <AppButton
          v-if="showGenerateScene"
          variant="ghost"
          size="icon-xs"
          :icon="IconGenerate"
          class="hover:bg-accent"
          tooltip="Generate scene illustration"
          @click="openChroniclerGenerate"
        />
        <!-- Scene library browses images already generated — not itself a
             generation action, so it stays available regardless of the AI
             toggle or which providers are on. -->
        <AppButton
          variant="ghost"
          size="icon-xs"
          :icon="IconImages"
          class="hover:bg-accent"
          tooltip="Scene library"
          @click="showChroniclerLibrary = true"
        />
      </template>
    </RichTextEditor>
  </div>

  <!-- Inline calendar event creation modal -->
  <InlineCalendarEventModal
    v-model="showEventModal"
    @event-created="onEventCreated"
  />

  <ChroniclerLibraryPicker
    :visible="showChroniclerLibrary"
    @close="showChroniclerLibrary = false"
    @select="onChroniclerSelect"
  />

  <PaywallModal v-model="showPaywall" resource="notes" />
</template>

<script setup lang="ts">
import { useConfirm } from "@/composables/useConfirm";
const { confirm } = useConfirm();
import { ref, computed, onMounted, watch } from "vue";
import { useRecordDraft } from "@/composables/useRecordDraft";
import DraftConflictNotice from "@/components/common/feedback/DraftConflictNotice.vue";
import { useRoute, useRouter, type RouteLocationNormalized } from "vue-router";
import { useUnsavedGuard } from "@/composables/useUnsavedGuard";
import RichTextEditor from "../common/richtext/RichTextEditor.vue";
import InlineCalendarEventModal from "@/components/calendar/InlineCalendarEventModal.vue";
import ChroniclerLibraryPicker from "./ChroniclerLibraryPicker.vue";
import NoteSessionDatesPanel from "./NoteSessionDatesPanel.vue";
import NoteSessionPicker from "./NoteSessionPicker.vue";
import { IconDelete, IconGenerate, IconImages, IconNote, IconPin, IconSave } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import TagInput from "@/components/common/controls/TagInput.vue";
import AudienceValueRevealControl from "@/components/common/reveal/AudienceValueRevealControl.vue";
import {
  useCreateNote,
  useUpdateNote,
  useDeleteNote,
} from "@/composables/notes/useNotes";
import { useEntityMentionItems } from "@/composables/notes/useEntityMentionItems";
import { provideNoteSurface } from "@/composables/notes/useNoteSurface";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import type { AskRecordRef } from "@edge-shared/agent/askContract";
import { useAllCampaignSessions, useCampaignSessions } from "@/composables/sessions/useCampaignSessions";
import { useClaimRecapNote } from "@/composables/sessions/useRecapNote";
import { useToast } from "@/composables/useToast";
import { noteHomeRoute } from "@/lib/notes/noteSessions";
import { useNoteSession } from "@/composables/notes/useNoteSession";
import { useNoteCalendarSync } from "@/composables/notes/useNoteCalendarSync";
import { useDeleteCalendarEvent } from "@/composables/calendar/useCalendarEvents";
import type { Audience } from "@/types/audience.types";
import type { Note, NoteSessionDates } from "@/types/notes.types";
import type { ChronicleInsert } from "@/types/chronicler.types";
import type { CalendarEvent } from "@/types/calendar.types";
import type { IllustrationTarget } from "@/lib/tiptap/nodeViewTypes";
import { markEdited, type AiProvenance } from "@/ai/provenance";
import { normalizeTag } from "@/lib/tags";
import { useCampaignStore } from "@/stores/campaign";
import { useCampaignProviders } from "@/composables/ai/useCampaignProviders";
import { sendCampaignAnnouncement } from "@/composables/campaign/useCampaignBroadcast";
import { storeToRefs } from "pinia";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import { isQuotaExceeded } from "@/lib/quotaError";

const props = defineProps<{ note: Note | null }>();
const router = useRouter();
const route = useRoute();

/** `/notes/new?session=<id>`: the Sessions page's "Write notes" link. */
function queryString(key: string): string | null {
  const value = route.query[key];
  return typeof value === "string" && value !== "" ? value : null;
}

// The editor's local copy of the note (#946). Untouched fields follow the server
// when the note refetches; save() sends only the columns the DM changed.
interface NoteDraft {
  title: string;
  body: string | null;
  /** The session this note records (`campaign_sessions.id`); a note with one is that session's chronicle entry. */
  sessionId: string | null;
  isPinned: boolean;
  audience: Audience;
  audienceMembers: string[];
  tags: string[];
  // Set when a Chronicle write is inserted (see onChroniclerWrite below);
  // preserved across unrelated edits so re-saving a note doesn't erase a prior
  // generation's record — never cleared back to null once populated (#606).
  aiProvenance: AiProvenance | null;
  // Grouped into one NoteSessionDates value — NoteSessionDatesPanel owns the
  // fields, the prefill-from-last-session logic, and the calendar adapter.
  sessionDates: NoteSessionDates;
  // Managed by syncSessionCalendarEvent — never edited here, carried so the
  // row builder sees it.
  linkedCalendarEventId: string | null;
}

function toDraft(note: Note | null): NoteDraft {
  return {
    title: note?.title ?? "",
    body: note?.content ?? null,
    sessionId: note ? note.session_id : queryString("session"),
    isPinned: note?.is_pinned ?? false,
    audience: note?.audience ?? "nobody",
    audienceMembers: [...(note?.audience_members ?? [])],
    tags: [...(note?.tags ?? [])],
    aiProvenance: note?.ai_provenance ?? null,
    sessionDates: {
      startYear:  note?.session_start_year ?? null,
      startMonth: note?.session_start_month ?? null,
      startDay:   note?.session_start_day ?? null,
      endYear:    note?.session_end_year ?? null,
      endMonth:   note?.session_end_month ?? null,
      endDay:     note?.session_end_day ?? null,
      realDate:   note?.session_real_date ?? null,
    },
    linkedCalendarEventId: note?.linked_calendar_event_id ?? null,
  };
}

const { draft, dirty, conflicts, changes, commit, reset } = useRecordDraft({
  source: () => props.note,
  identity: (note) => note.id,
  toDraft,
});

const CONFLICT_LABELS: Record<keyof NoteDraft, string> = {
  title: "Title",
  body: "Note text",
  sessionId: "Session",
  isPinned: "Pinned",
  audience: "Shared with",
  audienceMembers: "Shared with",
  tags: "Tags",
  aiProvenance: "AI provenance",
  sessionDates: "Session dates",
  linkedCalendarEventId: "Calendar event",
};
const conflictLabels = computed(() => [...new Set(conflicts.value.map((key) => CONFLICT_LABELS[key]))]);

// The body as of the last Chronicle insert this session. Null until one happens:
// accepting an AI draft isn't itself a human edit, so save() diffs the body
// against this when set, and against the server's copy otherwise (#606).
const aiInsertedContent = ref<{ content: string | null } | null>(null);
// The title as of the last Chronicle insert that supplied one. Null unless the
// model actually wrote this note's title — a DM-written title is not AI-authored
// and must never be diffed as though it were.
const aiTitleSnapshot = ref<string | null>(null);
const saving = ref(false);
const deleting = ref(false);
const showPaywall = ref(false);
const saveError = ref("");

const { mentionItems: entityMentionItems } = useEntityMentionItems();

// ── Chronicler ────────────────────────────────────────────────────────────────
const showChroniclerLibrary  = ref(false);

const campaignStore = useCampaignStore();
// The generate controls need AI on and a provider the campaign can actually
// run on (useCampaignProviders resolves it the way the edge functions do);
// with AI off they are hidden outright, while the scene library stays.
const { textProvider, imageProvider } = useCampaignProviders();
const showWriteChronicle = computed(() => campaignStore.canGenerate && textProvider.value !== null);
const showGenerateScene = computed(() => campaignStore.canGenerate && imageProvider.value !== null);

// Write Chronicle and Scene illustration are cards in the Familiar (#1270), opened with this note as their target; a
// note not saved yet has none, and the card fills the open editor all the same (`provideNoteSurface` below).
const { open: openGenerator } = useOpenGenerator();
// This editor's instance token (`provideNoteSurface`, set below): a function body reads it only after setup has run.
let noteInstance = "";

/**
 * The card's target: the saved note, or, for a note not saved yet, this editor's instance token. Either way the card
 * writes into this note only, never into whichever note editor happens to be open when it finishes.
 */
function noteTarget(): { target: AskRecordRef } {
  const note = props.note;
  return { target: { type: "note", id: note?.id ?? noteInstance, name: draft.title.trim() || note?.title || "This note" } };
}

function openChroniclerGenerate() {
  // Defensive: the toolbar button is hidden while AI is off, so this only
  // guards a stray keyboard/programmatic trigger.
  if (!campaignStore.canGenerate) return;
  // A toolbar scene goes to the cursor: a suggestion clicked earlier and left is not what this one replaces.
  illustrationTarget.value = null;
  openGenerator("scene_illustration", noteTarget());
}

function openChroniclerWrite() {
  if (!campaignStore.canGenerate) return;
  openGenerator("chronicle", noteTarget());
}

// `?chronicler=1` ("Draft with the Chronicler", and a recap with no note yet) opens the card, once per time it is asked:
// on arrival, or when a recap lands on the editor that is already open. The provider resolves after mount, so this
// waits for it; setup has finished by then, so `noteTarget()` is complete.
onMounted(() => {
  watch(
    () => queryString("chronicler") === "1" && showWriteChronicle.value,
    (asked) => {
      if (asked) openChroniclerWrite();
    },
    { immediate: true },
  );
});

function onChroniclerStarted(job: { jobId: string; prompt: string; size: string }) {
  rteRef.value?.insertPendingImage(job, illustrationTarget.value);
  // Only the first scene takes the suggestion's place, the rest go to the cursor like any other generation.
  illustrationTarget.value = null;
}

function onChroniclerSelect(url: string) {
  rteRef.value?.insertImageAtCursor(url);
}

function onChroniclerWrite(chronicle: ChronicleInsert) {
  rteRef.value?.insertChronicleContent(chronicle.markdown, chronicle.aiProvenance?.model ?? null);
  // The title line the model wrote is a title, not prose — the dialog parsed it
  // out and showed the DM exactly these two values before they pressed Insert.
  if (chronicle.title) {
    draft.title = chronicle.title;
    aiTitleSnapshot.value = chronicle.title;
  }
  if (chronicle.sessionNum !== null && draft.sessionId === null) {
    // The model named a session by number: linking the note to it makes it that
    // session's chronicle entry. Numbers may repeat across the log; the most recent holder is the likely one.
    const named = sessions.value?.find((s) => s.number === chronicle.sessionNum);
    if (named) draft.sessionId = named.id;
  }
  if (chronicle.tags.length > 0) {
    // Merge, not replace — the DM's own tag bar may already hold tags this
    // note started with. Skip anything already present under a different
    // spelling (stored tags are inconsistent — see reconcileChronicleTags).
    const already = new Set(draft.tags.map(normalizeTag));
    const toAdd = chronicle.tags.filter((t) => !already.has(normalizeTag(t)));
    draft.tags = [...draft.tags, ...toAdd];
  }
  if (chronicle.aiProvenance) {
    draft.aiProvenance = chronicle.aiProvenance;
    // insertChronicleContent() runs synchronously through Tiptap's onUpdate →
    // emit("update:modelValue") → this component's v-model handler, so `body`
    // already reflects the insert here. Accepting the AI draft as-is isn't a
    // human edit, so move the baseline forward to match.
    aiInsertedContent.value = { content: draft.body };
  }
}

const illustrationTarget = ref<IllustrationTarget | null>(null);

function onIllustrationClick(target: IllustrationTarget) {
  // The chip renders inert while AI is off; this guards a stray trigger.
  if (!campaignStore.canGenerate) return;
  illustrationTarget.value = target;
  openGenerator("scene_illustration", { ...noteTarget(), concept: target.prompt });
}

// What the Familiar's cards fill: this editor's text, title, session and tags (see `useNoteSurface`).
noteInstance = provideNoteSurface({
  noteId: () => props.note?.id ?? null,
  title: () => draft.title,
  sessionNum: () => linkedSession.value?.number ?? null,
  insertChronicle: onChroniclerWrite,
  insertScene: onChroniclerStarted,
});

// ── Inline event modal ────────────────────────────────────────────────────────
const showEventModal = ref(false);
const rteRef = ref<InstanceType<typeof RichTextEditor> | null>(null);

function onEventCreated(event: CalendarEvent) {
  rteRef.value?.insertCalendarEventRef({
    eventId: event.id,
    label: event.title,
    year: event.year,
    month: event.month,
  });
}

// ── Mutations ─────────────────────────────────────────────────────────────────
const { data: sessions } = useCampaignSessions();
const linkedSession = useNoteSession(() => draft.sessionId);
// Every row, planned ones included: which note is a session's recap decides where this editor leaves to.
const { data: sessionRows } = useAllCampaignSessions();
const claimRecap = useClaimRecapNote();
const toast = useToast();
// "Write the notes" and its siblings (`sessionNoteRoute`): the first save names the note as the session's recap.
const writingRecap = queryString("recap") === "1";

/** True when the new note now stands as its session's recap. A refused claim leaves the note saved and says so. */
async function claimAsRecap(noteId: string): Promise<boolean> {
  if (!writingRecap || draft.sessionId === null) return false;
  try {
    return (await claimRecap(draft.sessionId, noteId)) === noteId;
  } catch (cause) {
    toast.error(toast.fromError(cause));
    return false;
  }
}

const { mutateAsync: create } = useCreateNote();
const { mutateAsync: update } = useUpdateNote();
const { mutateAsync: del } = useDeleteNote();
const { mutateAsync: deleteCalEvent } = useDeleteCalendarEvent();
const { syncSessionCalendarEvent } = useNoteCalendarSync();
const { activeCampaignId } = storeToRefs(useCampaignStore());

// A pure function of its draft: useRecordDraft runs it over the server copy too,
// to find which columns the DM actually changed.
function buildPayload(d: NoteDraft) {
  const isSession = d.sessionId !== null;
  return {
    title: d.title.trim() || "Untitled Note",
    session_id: d.sessionId,
    is_pinned: d.isPinned,
    audience: d.audience,
    audience_members: d.audienceMembers,
    tags: d.tags,
    content: d.body ?? null,
    ai_provenance: d.aiProvenance,
    session_start_year:  isSession ? (d.sessionDates.startYear ?? null) : null,
    session_start_month: isSession ? (d.sessionDates.startMonth ?? null) : null,
    session_start_day:   isSession ? (d.sessionDates.startDay ?? null) : null,
    session_end_year:    isSession ? (d.sessionDates.endYear ?? null) : null,
    session_end_month:   isSession ? (d.sessionDates.endMonth ?? null) : null,
    session_end_day:     isSession ? (d.sessionDates.endDay ?? null) : null,
    session_real_date:   isSession ? (d.sessionDates.realDate ?? null) : null,
    linked_calendar_event_id: d.linkedCalendarEventId,
  };
}

// ── Leaving with unsaved work ─────────────────────────────────────────────────
// A chronicle costs credits and exists only in this editor until Save, and the
// same is true of anything typed here. Navigating away — the browser's back
// button out of `?edit=true` most of all — used to discard all of it without a
// word. The payload is the comparison because it is already the exact set of
// values that would be written. The draft compares itself against the server copy.

const isDirty = dirty;

/** Whether NoteDetailView will still be rendering this editor afterwards. */
function editorSurvives(to: RouteLocationNormalized): boolean {
  return to.name === "note-new" || (to.name === "note-detail" && to.query.edit === "true");
}

// Registers both onBeforeRouteLeave and onBeforeRouteUpdate — the latter catches
// the browser's Back button dropping `?edit=true`, a same-route *update* that a
// leave guard alone never sees, even though NoteDetailView's v-if unmounts this
// editor a moment later all the same. See useUnsavedGuard's docstring.
const { allowLeave } = useUnsavedGuard({
  isDirty: () => isDirty.value,
  survives: editorSurvives,
  ask: () =>
    confirm("This note has unsaved changes, including any chronicle you inserted.", {
      title: "Discard changes",
      confirmLabel: "Discard",
    }),
});

// ── Session calendar event sync ───────────────────────────────────────────────
// syncSessionCalendarEvent itself (create/update/delete + the note write-back)
// lives in useNoteCalendarSync — see that module for the circular-FK ordering.
function calendarSyncInput(noteId: string) {
  return {
    noteId,
    title: draft.title,
    session: linkedSession.value,
    dates: draft.sessionDates,
    isSession: draft.sessionId !== null,
    existingEventId: props.note?.linked_calendar_event_id ?? null,
    campaignId: activeCampaignId.value,
  };
}

async function save() {
  if (!draft.title.trim() && !draft.body) return;
  saving.value = true;
  saveError.value = "";
  const wasShared = props.note !== null && props.note.audience !== "nobody";
  const nowShared = draft.audience !== "nobody";
  const justShared = nowShared && !wasShared;
  try {
    if (props.note) {
      // Material edit detection (#606): only AI-authored values count —
      // pin state, tags and visibility never are. The body always
      // can be, and the title can be too, since a Chronicle insert may have
      // written it. Both are diffed against the last known AI-authored
      // snapshot rather than the loaded row, so accepting a draft as-is isn't
      // itself an edit (see aiContentSnapshot / aiTitleSnapshot above).
      const titleEdited =
        aiTitleSnapshot.value !== null && draft.title.trim() !== aiTitleSnapshot.value;
      const aiBaseline = aiInsertedContent.value ? aiInsertedContent.value.content : props.note.content;
      if (draft.body !== aiBaseline || titleEdited) {
        draft.aiProvenance = markEdited(draft.aiProvenance);
      }

      // Only the columns the DM touched: the rest may have moved on the server
      // since this note loaded, and a whole-row write would put them back (#946).
      const changed = changes(buildPayload);
      if (Object.keys(changed).length > 0) await update({ id: props.note.id, update: changed });
      commit();
      await syncSessionCalendarEvent(calendarSyncInput(props.note.id));
      if (justShared && activeCampaignId.value)
        void sendCampaignAnnouncement(
          activeCampaignId.value,
          `📜 Note shared: "${draft.title.trim()}"`,
          { entity_type: "note", entity_id: props.note.id },
        );
      allowLeave();
      router.push(noteHomeRoute(props.note.id, draft.sessionId, sessionRows.value));
    } else {
      const created = await create(buildPayload(draft));
      const isRecap = await claimAsRecap(created.id);
      await syncSessionCalendarEvent(calendarSyncInput(created.id));
      if (nowShared && activeCampaignId.value)
        void sendCampaignAnnouncement(
          activeCampaignId.value,
          `📜 Note shared: "${created.title}"`,
          { entity_type: "note", entity_id: created.id },
        );
      allowLeave();
      // A recap is read on its session's page; any other new note opens in view mode.
      router.replace(isRecap ? `/sessions/${draft.sessionId}` : `/notes/${created.id}`);
    }
  } catch (e: unknown) {
    if (isQuotaExceeded(e)) { showPaywall.value = true; return; }
    saveError.value = e instanceof Error ? e.message : "Failed to save";
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (!props.note) return;
  if (deleting.value) return;
  if (!(await confirm(`Delete "${props.note.title}"? This cannot be undone.`)))
    return;
  deleting.value = true;
  // Asked before the delete, which clears the session's pointer.
  const home = noteHomeRoute(props.note.id, props.note.session_id, sessionRows.value);
  try {
    if (props.note.linked_calendar_event_id)
      await deleteCalEvent(props.note.linked_calendar_event_id);
    await del(props.note.id);
    allowLeave();
    router.push(home);
  } catch {
    // failure is surfaced to the user by the mutation's onError toast
  } finally {
    deleting.value = false;
  }
}
</script>

<style scoped>
@reference "@/assets/main.css";

.note-editor :deep(.ProseMirror) {
  @apply text-body text-foreground outline-none min-h-96;
}
.note-editor :deep(.ProseMirror p) {
  @apply mb-3 leading-relaxed;
}
.note-editor :deep(.ProseMirror h1) {
  @apply text-title font-bold mb-3 mt-5 first:mt-0;
}
.note-editor :deep(.ProseMirror h2) {
  @apply text-heading-lg font-bold mb-2 mt-4 first:mt-0;
}
.note-editor :deep(.ProseMirror h3) {
  @apply text-heading-sm font-bold mb-2 mt-3 first:mt-0;
}
.note-editor :deep(.ProseMirror ul) {
  @apply list-disc pl-5 mb-3 space-y-1;
}
.note-editor :deep(.ProseMirror ol) {
  @apply list-decimal pl-5 mb-3 space-y-1;
}
.note-editor :deep(.ProseMirror blockquote) {
  @apply border-l-2 border-primary/50 pl-4 italic text-muted-foreground my-3;
}
.note-editor :deep(.ProseMirror hr) {
  @apply border-t border-primary/30 my-4;
}
.note-editor :deep(.ProseMirror p.is-editor-empty:first-child::before) {
  content: attr(data-placeholder);
  @apply text-muted-foreground/50 italic pointer-events-none float-left h-0;
}
</style>
