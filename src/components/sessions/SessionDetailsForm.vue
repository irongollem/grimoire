<template>
  <section class="space-y-3">
    <div class="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <div class="space-y-1.5">
        <label for="session-number" class="text-label-lg font-semibold text-foreground">Session number</label>
        <AppInput id="session-number" v-model.number="draft.number" type="number" size="md" placeholder="No number" block />
      </div>
      <div class="space-y-1.5">
        <label for="session-title" class="text-label-lg font-semibold text-foreground">Title</label>
        <AppInput id="session-title" v-model="draft.title" size="md" placeholder="Into the Mere" block />
      </div>
    </div>
    <!-- A session logged after the fact dates by the day the DM gives it, so
         that day is theirs to correct. A run session dates by its own clock. -->
    <div v-if="loggedByHand" class="space-y-1.5">
      <label for="session-played-on" class="text-label-lg font-semibold text-foreground">Played on</label>
      <VueDatePicker
        v-model="draft.playedOn"
        :input-attrs="{ id: 'session-played-on', clearable: false }"
        :time-config="{ enableTimePicker: false }"
        :teleport="true"
        model-type="yyyy-MM-dd"
        :formats="{ input: 'yyyy-MM-dd' }"
        placeholder="Pick a day…"
        class="grimoire-datepicker w-fit"
      />
    </div>

    <!-- A session that is still a plan: when it is, how long, whether it is on, and what the table has said.
         A renamed regular evening keeps the rhythm's day, time and length, so only its note is the DM's here. -->
    <template v-if="planned">
      <SegmentedControl
        v-if="draft.status !== 'regular'"
        v-model="draft.status"
        :options="STATUS_OPTIONS"
        aria-label="Proposed or confirmed"
      />
      <div v-if="draft.status !== 'regular'" class="grid gap-3 sm:grid-cols-2">
        <div class="space-y-1.5 sm:col-span-2">
          <label for="plan-when" class="text-label-lg font-semibold text-foreground">Day and time</label>
          <VueDatePicker
            v-model="draft.when"
            :input-attrs="{ id: 'plan-when', clearable: false }"
            :teleport="true"
            placeholder="Pick a day and time…"
            class="grimoire-datepicker w-fit"
          />
        </div>
        <div class="space-y-1.5">
          <label for="plan-hours" class="text-label-lg font-semibold text-foreground">Length (hours)</label>
          <AppInput id="plan-hours" v-model.number="draft.hours" type="number" min="0.5" step="0.5" size="md" block />
        </div>
        <div class="space-y-1.5">
          <label for="plan-min" class="text-label-lg font-semibold text-foreground">At least</label>
          <AppInput id="plan-min" v-model.number="draft.minAttendance" type="number" min="1" size="md" block />
        </div>
      </div>
      <div class="space-y-1.5">
        <label for="plan-note" class="text-label-lg font-semibold text-foreground">Note to the players</label>
        <AppInput id="plan-note" v-model="draft.note" size="md" placeholder="Bring snacks…" block />
      </div>
    </template>
    <AutosaveStatus :status="status" :error="saveError" />

    <SessionRsvpList v-if="planned && draft.status !== 'regular'" :session-id="session.id" :date="session.scheduled_on" />
    <p v-else-if="planned" class="text-caption text-muted-foreground">
      A regular evening: players tell you they cannot make it, and the schedule shows who.
    </p>

    <p v-if="!loggedByHand && !planned" class="text-body text-foreground">
      <span class="text-muted-foreground">Played:</span> {{ playedLine }}
    </p>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive } from "vue";
import { VueDatePicker } from "@vuepic/vue-datepicker";
import "@/assets/vendor/datepicker.css";
import AppInput from "@/components/common/controls/AppInput.vue";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import SessionRsvpList from "@/components/sessions/SessionRsvpList.vue";
import AutosaveStatus from "@/components/common/feedback/AutosaveStatus.vue";
import { useUpdateCampaignSession } from "@/composables/sessions/useCampaignSessions";
import { useAutosave } from "@/composables/useAutosave";
import { sessionPlayedLine } from "@/lib/sessions/sessionLog";
import { fromDateAndTime, toDateAndTime } from "@/lib/sessions/pickedDateTime";
import { isPlanned } from "@/lib/sessions/sessionSchedule";
import type { CampaignSession, ScheduleStatus } from "@/types/session.types";

/**
 * A session's number, title and (for one never run through Start) the day it
 * was played, which save themselves; for a session that is still only a plan,
 * its day, time, length, status, quorum and note too. The page keys this
 * component on the session id, so another session is a fresh draft and the
 * unmount flush writes the old one first.
 */
const { session } = defineProps<{ session: CampaignSession }>();

interface Draft {
  number: number | null;
  title: string;
  /** "YYYY-MM-DD"; null only for a hand-logged session that never had a day. */
  playedOn: string | null;
  // The plan, used only while the session is one (`planned`).
  when: Date | null;
  hours: number;
  /** Only read for a planned row, whose status is always set; a held row's draft never saves it. */
  status: ScheduleStatus;
  minAttendance: number;
  note: string;
}

const STATUS_OPTIONS: SegmentedOption<"proposed" | "confirmed">[] = [
  { value: "proposed", label: "Proposed" },
  { value: "confirmed", label: "Confirmed" },
];

const update = useUpdateCampaignSession();

const initial = (): Draft => ({
  number: session.number,
  title: session.title ?? "",
  playedOn: session.played_on,
  when: session.scheduled_on === null ? null : fromDateAndTime(session.scheduled_on, session.scheduled_time),
  hours: (session.duration_minutes ?? 240) / 60,
  status: session.schedule_status ?? "confirmed",
  minAttendance: session.min_attendance ?? 1,
  note: session.schedule_note ?? "",
});
const draft = reactive<Draft>(initial());
const sessionId = session.id;
const planned = isPlanned(session);
const loggedByHand = session.started_at === null && !planned;

const { status, saveError } = useAutosave({
  draft,
  initial,
  equal: (a, b) =>
    a.number === b.number &&
    a.title === b.title &&
    a.playedOn === b.playedOn &&
    a.when?.getTime() === b.when?.getTime() &&
    a.hours === b.hours &&
    a.status === b.status &&
    a.minAttendance === b.minAttendance &&
    a.note === b.note,
  async save(snapshot) {
    await update.mutateAsync({
      id: sessionId,
      update: {
        number: snapshot.number,
        title: snapshot.title.trim() || null,
        // A run session's day is its started_at; only a hand-logged one carries played_on.
        ...(loggedByHand && snapshot.playedOn !== null ? { played_on: snapshot.playedOn } : {}),
        ...(planned ? planUpdate(snapshot) : {}),
      },
    });
  },
  errorMessage: "The session could not be saved",
});

/** The plan columns of a planned session's draft. A renamed regular evening only has a note of its own to change. */
function planUpdate(snapshot: Draft) {
  const note = snapshot.note.trim() || null;
  if (snapshot.status === "regular" || snapshot.when === null) return { schedule_note: note };
  const { date, time } = toDateAndTime(snapshot.when);
  return {
    scheduled_on: date,
    scheduled_time: time,
    duration_minutes: snapshot.hours > 0 ? Math.round(snapshot.hours * 60) : null,
    schedule_status: snapshot.status,
    min_attendance: Math.max(1, Math.round(snapshot.minAttendance) || 1),
    schedule_note: note,
  };
}

const playedLine = computed(() => sessionPlayedLine(session));
</script>
