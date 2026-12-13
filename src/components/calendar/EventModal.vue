<template>
  <AppModal :open="open" size="md" :labelled-by="headingId" :backdrop-dismiss="false" @close="close">
    <!-- Header -->
    <header class="flex shrink-0 items-center justify-between px-5 py-4 border-b border-border">
      <div class="flex items-center gap-2">
        <div class="w-2.5 h-2.5 rounded-full shrink-0" :style="{ backgroundColor: editEvent ? eventColor(editEvent) : EVENT_TYPE_COLORS['campaign'] }" />
        <h2 :id="headingId" class="text-heading font-bold text-foreground">
          {{ isSessionNote ? (linkedNote?.title ?? 'Session Note') : (editEvent ? "Edit Event" : "New Event") }}
        </h2>
      </div>
      <AppButton variant="ghost" size="icon-xs" icon-size="md" :icon="IconClose" aria-label="Close" @click="close" />
    </header>

    <!-- Session note read-only view -->
    <template v-if="isSessionNote">
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4">
        <div v-if="linkedNoteLoading" class="flex justify-center py-8">
          <LoadingSpinner />
        </div>
        <template v-else-if="linkedNote">
          <!-- Meta badges -->
          <div class="flex flex-wrap gap-1.5">
            <span v-if="linkedSession" class="text-label bg-primary/10 text-primary rounded px-2 py-0.5">
              {{ sessionShortLabel(linkedSession) }}
            </span>
            <TagChip v-if="linkedNote.session_real_date">
              {{ linkedNote.session_real_date }}
            </TagChip>
            <TagChip v-for="tag in linkedNote.tags" :key="tag" class="bg-muted/40">
              {{ tag }}
            </TagChip>
          </div>
          <!-- Content -->
          <RichTextViewer :content="linkedNote.content" />
        </template>
        <p v-else class="text-body text-muted-foreground italic">Note not found.</p>
      </div>
      <!-- Footer -->
      <div class="shrink-0 flex items-center justify-between border-t border-border px-5 py-4">
        <AppButton variant="subtle" size="md" label="Close" @click="close" />
        <AppButton
          v-if="linkedNote"
          :to="`/notes/${linkedNote.id}`"
          variant="primary"
          size="md"
          label="Open in Notes →"
          @click="close"
        />
      </div>
    </template>

    <!-- Form -->
    <form v-else class="min-h-0 flex-1 flex flex-col overflow-hidden" @submit.prevent="submit">
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4">
        <!-- Title -->
        <div>
          <label
            class="block text-label-lg font-semibold text-muted-foreground mb-1"
          >
            TITLE
          </label>
          <AppInput
            v-model="form.title"
            required
            type="text"
            tone="muted"
            size="body"
            placeholder="Event name…"
          />
        </div>

        <!-- Event type picker -->
        <EventModalTypePicker
          :event-type="form.event_type"
          :color="typeColor"
          @update:event-type="form.event_type = $event"
          @close="close"
        />

        <!-- Date picker -->
        <EventModalDatePicker
          :date-type="form.date_type"
          :year="form.year"
          :month="form.month"
          :day="form.day"
          :festival-day="form.festival_day"
          :is-multi-day="form.is_multi_day"
          :end-year="form.end_year"
          :end-month="form.end_month"
          :end-day="form.end_day"
          :months="adapter.months"
          :day-max="daysInChosenMonth(form.year, form.month)"
          :end-day-max="daysInChosenMonth(form.end_year ?? form.year, form.end_month)"
          :available-festivals="availableFestivals"
          @update:date-type="setDateType"
          @update:year="form.year = $event"
          @update:month="form.month = $event"
          @update:day="form.day = $event"
          @update:festival-day="form.festival_day = $event"
          @update:is-multi-day="form.is_multi_day = $event"
          @update:end-year="form.end_year = $event"
          @update:end-month="form.end_month = $event"
          @update:end-day="form.end_day = $event"
        />

        <!-- Description -->
        <div>
          <div class="mb-1 flex items-center justify-between gap-2">
            <label class="block text-label-lg font-semibold text-muted-foreground">
              DESCRIPTION
              <span class="text-muted-foreground font-fell normal-case tracking-normal">(optional)</span>
            </label>
            <AppButton
              v-if="campaign.isAiEnabled"
              type="button"
              variant="link"
              size="inline"
              :icon="IconGenerate"
              label="Draft with AI"
              @click="draftWithAi()"
            />
          </div>
          <RichTextEditor
            v-model="form.description"
            placeholder="What happened…"
            size="md"
          />
        </div>

        <!-- Travel fields: location + party members -->
        <template v-if="form.event_type === 'travel'">
          <EventModalTravelFields
            :linked-location-id="linkedLocationId"
            :travel-party-member-ids="form.travel_party_member_ids"
            :locations="locations ?? []"
            :party="party ?? []"
            @update:linked-location-id="linkedLocationId = $event"
            @update:travel-party-member-ids="form.travel_party_member_ids = $event"
          />
        </template>

        <!-- Entity link (read-only when editing a non-travel pinned event) -->
        <div v-if="entityRoute && form.event_type !== 'travel'" class="flex items-center gap-2 rounded-md border border-border bg-muted/50 px-3 py-2">
          <component :is="entityIconComponent" class="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <span class="text-body text-muted-foreground flex-1 capitalize">
            Pinned {{ editEvent?.event_type }}
          </span>
          <AppButton
            :to="entityRoute"
            variant="link"
            size="inline"
            label="Open →"
            @click="close"
          />
        </div>

        <!-- Player visibility toggle -->
        <AppCheckbox
          v-model="form.player_visible"
          label="Visible to players"
          class="gap-2.5 select-none"
        />
      </div>

      <DraftConflictNotice
        :fields="conflictLabels"
        :on-discard="reset"
        class="mx-5 mb-2"
      />

      <!-- Actions -->
      <div class="shrink-0 flex items-center justify-between gap-2 px-5 py-3">
        <AppButton
          v-if="editEvent"
          variant="destructive"
          size="md"
          :label="isDeleting ? 'Deleting…' : 'Delete'"
          :disabled="isPending || isDeleting"
          @click="deleteAndClose"
        />
        <div v-else />
        <div class="flex gap-2">
          <AppButton variant="subtle" size="md" label="Cancel" @click="close" />
          <AppButton
            type="submit"
            variant="primary"
            size="md"
            :label="isPending ? 'Saving…' : editEvent ? 'Save Changes' : 'Create Event'"
            :disabled="isPending"
          />
        </div>
      </div>
    </form>
  </AppModal>
</template>

<script setup lang="ts">
import TagChip from "@/components/common/TagChip.vue";
import { watch, computed, useId } from "vue";
import { IconClose, IconGenerate, IconEncounter, IconLocation, IconQuest } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import DraftConflictNotice from "@/components/common/feedback/DraftConflictNotice.vue";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import { useNote } from "@/composables/notes/useNotes";
import { useNoteSession } from "@/composables/notes/useNoteSession";
import { sessionShortLabel } from "@/lib/sessions/sessionLabel";
import { sendCampaignAnnouncement } from "@/composables/campaign/useCampaignBroadcast";
import { useRecordDraft } from "@/composables/useRecordDraft";
import { useCalendarStore } from "@/stores/calendar";
import {
  useCreateCalendarEvent,
  useUpdateCalendarEvent,
  useDeleteCalendarEvent,
} from "@/composables/calendar/useCalendarEvents";
import { linkedEntityType, linkedEntityId, EVENT_TYPE_COLORS, eventColor } from "@/types/calendar.types";
import type {
  CalendarEvent,
  CalendarEventForm,
  CalendarEventInsert,
} from "@/types/calendar.types";
import { useCampaignStore } from "@/stores/campaign";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useParty, useUpdatePartyMember } from "@/composables/party/useParty";
import EventModalTypePicker from "./EventModalTypePicker.vue";
import { daysInMonth } from "@/lib/calendar/dayMath";
import EventModalDatePicker from "./EventModalDatePicker.vue";
import EventModalTravelFields from "./EventModalTravelFields.vue";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import { useAskFormFill } from "@/ai/ask/useAskFormFill";
import type { EventFormContext } from "@/ai/ask/adapters/eventDescriptionAskAdapter";
import { deepEqual } from "@/lib/utils";
import { markEdited } from "@/ai/provenance";
import { toTiptapJson } from "@/ai/useNpcGeneration";
import { formatEventDateLabel } from "@/lib/calendar/eventGeneration";
import type { CalendarEventDraft } from "@/ai/useCalendarEventGeneration";

const open = defineModel<boolean>({ required: true });
const props = defineProps<{
  editEvent?: CalendarEvent | null;
  initialDay?: number | null;
  /**
   * Fields a new event opens with, laid over the blank draft: the Atlas's
   * measured route fills in a travel event this way (#932). Ignored when
   * editing, where the server copy is the draft. It seeds the form on open and
   * is not re-applied, so the DM's edits are never overwritten.
   */
  prefill?: Partial<Omit<CalendarEventInsert, "campaign_id" | "color">>;
}>();

const calendar = useCalendarStore();
const { mutateAsync: createEvent, isPending: isCreating } =
  useCreateCalendarEvent();
const { mutateAsync: updateEvent, isPending: isUpdating } =
  useUpdateCalendarEvent();
const { mutateAsync: deleteEvent, isPending: isDeleting } =
  useDeleteCalendarEvent();
const { mutateAsync: updatePartyMember } = useUpdatePartyMember();
const campaign = useCampaignStore();
const { data: locations } = useAllLocations();
const { data: party } = useParty();

const linkedLocationId = computed({
  get: () => form.linked_location_id ?? "",
  set: (v: string) => { form.linked_location_id = v || null; },
});

const isPending = computed(() => isCreating.value || isUpdating.value || isDeleting.value);

// ── Session note read-only view ───────────────────────────────────────────────
const isSessionNote = computed(() =>
  !!props.editEvent?.linked_note_id && props.editEvent.event_type === "session",
);
const linkedNoteId = computed(() => props.editEvent?.linked_note_id ?? "");
const { data: linkedNote, isLoading: linkedNoteLoading } = useNote(linkedNoteId);
const linkedSession = useNoteSession(() => linkedNote.value?.session_id);

const headingId = useId();

type DateType = "regular" | "festival";

/**
 * The form state. The regular/festival toggle lives in the draft (rather than
 * beside it) so the row builder below can read it from its argument, and the
 * colour is not here at all: it is derived from the type (`eventColor`).
 */
type EventDraft = Omit<CalendarEventForm, "campaign_id" | "color"> & {
  date_type: DateType;
};

function toDraft(row: CalendarEvent | null): EventDraft {
  if (!row) {
    return {
      title: "",
      description: null,
      event_type: "campaign",
      date_type: "regular",
      year: calendar.currentYear,
      month: calendar.currentMonth,
      day: props.initialDay ?? 1,
      festival_day: null,
      is_multi_day: false,
      end_year: null,
      end_month: null,
      end_day: null,
      linked_quest_id: null,
      linked_encounter_id: null,
      linked_location_id: null,
      linked_note_id: null,
      travel_party_member_ids: [],
      player_visible: false,
      ai_provenance: null,
    };
  }
  return {
    title: row.title,
    description: row.description,
    event_type: row.event_type,
    date_type: row.festival_day ? "festival" : "regular",
    year: row.year,
    month: row.month,
    day: row.day,
    festival_day: row.festival_day,
    is_multi_day: row.is_multi_day,
    end_year: row.end_year,
    end_month: row.end_month,
    end_day: row.end_day,
    linked_quest_id: row.linked_quest_id,
    linked_encounter_id: row.linked_encounter_id,
    linked_location_id: row.linked_location_id,
    linked_note_id: row.linked_note_id,
    travel_party_member_ids: row.travel_party_member_ids ?? [],
    player_visible: row.player_visible ?? false,
    ai_provenance: row.ai_provenance ?? null,
  };
}

/** The columns a draft saves. Pure: `changes()` also runs it over the server copy. */
function buildRow(d: EventDraft): Omit<CalendarEventForm, "campaign_id"> {
  const { date_type, ...rest } = d;
  return {
    ...rest,
    color: eventColor(d),
    month: date_type === "regular" ? d.month : null,
    day: date_type === "regular" ? d.day : null,
    festival_day: date_type === "festival" ? d.festival_day : null,
    end_year: d.is_multi_day ? d.end_year : null,
    end_month: d.is_multi_day ? d.end_month : null,
    end_day: d.is_multi_day ? d.end_day : null,
  };
}

const { draft: form, conflicts, changes, commit, reset } = useRecordDraft({
  source: () => props.editEvent,
  identity: (row) => row.id,
  toDraft,
});

const CONFLICT_LABELS: Partial<Record<keyof EventDraft, string>> = {
  title: "Title",
  description: "Description",
  event_type: "Type",
  date_type: "Date",
  year: "Date",
  month: "Date",
  day: "Date",
  festival_day: "Date",
  is_multi_day: "Date",
  end_year: "Date",
  end_month: "Date",
  end_day: "Date",
  linked_location_id: "Location",
  travel_party_member_ids: "Travelling party",
  player_visible: "Visible to players",
};
const conflictLabels = computed(() => [
  ...new Set(conflicts.value.flatMap((key) => CONFLICT_LABELS[key] ?? [])),
]);

const typeColor = computed(() => eventColor(form));

const adapter = computed(() => calendar.adapter);

/** Days in the month the form names, from the calendar; a flat 30 was wrong for every other length. */
function daysInChosenMonth(year: number, month: number | null): number {
  return month === null ? 30 : daysInMonth(adapter.value, year, month);
}

// A day past the new month's end (31 after a switch to a 28-day month) would
// block the save through the input's max; take the month's last day instead.
watch(
  () => [form.year, form.month] as const,
  ([year, month]) => {
    if (form.day !== null && month !== null) form.day = Math.min(form.day, daysInChosenMonth(year, month));
  },
);
watch(
  () => [form.end_year ?? form.year, form.end_month] as const,
  ([year, month]) => {
    if (form.end_day !== null && month !== null) form.end_day = Math.min(form.end_day, daysInChosenMonth(year, month));
  },
);

const availableFestivals = computed(() =>
  adapter.value.intercalaryDays.filter(
    (d) => !d.isLeapOnly || adapter.value.isLeapYear(form.year),
  ),
);

// The dialog stays mounted while shut. Editing starts from the server copy
// (dropping edits abandoned last time); creating starts from a blank form.
watch(open, (isOpen) => {
  if (!isOpen) return;
  generated = null;
  if (props.editEvent) reset();
  else Object.assign(form, toDraft(null), props.prefill);
});

// ── Draft with AI ─────────────────────────────────────────────────────────────
/** What the model last wrote, so a save can tell whether the DM changed it. */
let generated: { title: string; description: string | null } | null = null;

const dateLabel = computed(() =>
  formatEventDateLabel({
    year: form.year,
    month: form.date_type === "regular" ? form.month : null,
    day: form.date_type === "regular" ? form.day : null,
    festivalDay: form.date_type === "festival" ? form.festival_day : null,
    monthName:
      form.month !== null
        ? (adapter.value.months.find((m) => m.num === form.month)?.name ?? null)
        : null,
  }),
);

// Draft with AI is a card in the Familiar that writes into this form while it is open (#1270).
const { open: openGenerator } = useOpenGenerator();
const { bind: bindDraft } = useAskFormFill<CalendarEventDraft, EventFormContext>(
  "event_description",
  { context: () => ({ dateLabel: dateLabel.value, eventType: form.event_type }), apply: applyDraft },
  () => open.value,
  () => props.editEvent?.id ?? null,
);

/** Opens the card bound to THIS form instance: its draft fills this event, never one opened later. */
function draftWithAi() {
  // An event is not one of the card's record types; the card reads only the token in `id` and the name.
  openGenerator("event_description", { target: bindDraft("note", form.title.trim() || "This event") });
}

function applyDraft(result: CalendarEventDraft) {
  // Only an empty title is filled, and the type only moves off the untouched
  // default: a DM's own choices are never overwritten by a draft.
  if (!form.title.trim()) form.title = result.title;
  if (form.event_type === "campaign" && result.event_type !== "campaign") {
    form.event_type = result.event_type as CalendarEvent["event_type"];
  }
  form.description = toTiptapJson(result.description);
  form.ai_provenance = result.ai_provenance;
  generated = { title: form.title, description: form.description };
}

/** Content the DM can edit; moving the date or visibility is not a material edit. */
function contentChangedSince(base: { title: string; description: string | null }): boolean {
  return form.title.trim() !== base.title.trim() || !deepEqual(form.description, base.description);
}

// An event handler rather than a watcher: a watcher would also fire when the
// draft is seeded or merged from the server, and overwrite the saved date.
function setDateType(type: DateType) {
  form.date_type = type;
  if (type === "festival") {
    form.month = null;
    form.day = null;
    form.festival_day = availableFestivals.value[0]?.name ?? null;
  } else {
    form.festival_day = null;
    form.month = calendar.currentMonth;
    form.day = 1;
  }
}

const ENTITY_ROUTES: Record<string, string> = {
  quest: "/quests",
  encounter: "/encounters",
  location: "/locations",
};

const entityRoute = computed(() => {
  if (!props.editEvent) return null;
  const type = linkedEntityType(props.editEvent);
  const id = linkedEntityId(props.editEvent);
  if (!type || !id) return null;
  return `${ENTITY_ROUTES[type]}/${id}`;
});

const entityIconComponent = computed(() => {
  if (!props.editEvent) return null;
  const type = linkedEntityType(props.editEvent);
  if (type === "quest") return IconQuest;
  if (type === "encounter") return IconEncounter;
  if (type === "location") return IconLocation;
  return null;
});

function close() {
  open.value = false;
}

async function deleteAndClose() {
  await deleteEvent(props.editEvent!.id);
  close();
}

async function submit() {
  const base = generated ?? props.editEvent;
  if (form.ai_provenance && base && contentChangedSince(base)) {
    form.ai_provenance = markEdited(form.ai_provenance);
  }
  const payload = buildRow(form);

  const justSharedToPlayers =
    payload.player_visible && !(props.editEvent?.player_visible ?? false);

  if (props.editEvent) {
    // Only the columns the user changed: a stale form never rewrites the rest.
    // campaign_id is never part of an update.
    const update = changes(buildRow);
    if (Object.keys(update).length > 0) {
      await updateEvent({ id: props.editEvent.id, update });
    }
    commit();
  } else {
    await createEvent({ ...payload, campaign_id: campaign.activeCampaignId });
  }

  if (justSharedToPlayers && campaign.activeCampaignId) {
    void sendCampaignAnnouncement(
      campaign.activeCampaignId,
      `📅 Calendar event shared: "${payload.title}"`,
    );
  }

  if (payload.event_type === "travel" && payload.travel_party_member_ids.length) {
    await Promise.allSettled(
      payload.travel_party_member_ids.map((memberId) =>
        updatePartyMember({
          id: memberId,
          update: { current_location_id: payload.linked_location_id },
        }),
      ),
    );
  }

  close();
}
</script>
