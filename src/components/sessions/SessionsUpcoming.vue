<template>
  <SessionsSection title="Upcoming">
    <!-- A planned evening that has gone by without being run. One tap each, because the log only counts what happened. -->
    <div v-if="missed.length > 0" class="space-y-2 rounded-lg border border-tone-caution/40 bg-tone-caution/10 px-4 py-3">
      <p class="text-label-lg font-semibold text-foreground">Did these happen?</p>
      <ul class="space-y-2">
        <li v-for="row in missed" :key="row.id" class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span class="min-w-0 flex-1 basis-40 text-body text-foreground">
            {{ planLabel(row) }}
            <span class="text-muted-foreground">· {{ row.scheduled_on ? formatStartDay(row.scheduled_on) : "" }}</span>
          </span>
          <span class="flex items-center gap-1">
            <AppButton variant="tinted" tone="success" emphasis="soft" size="xs" label="We played it" :disabled="busy" @click="played(row)" />
            <AppButton variant="ghost" size="xs" class="hover:text-destructive" label="Remove" :disabled="busy" @click="removeMissed(row)" />
          </span>
        </li>
      </ul>
    </div>

    <ListSkeleton v-if="isLoading" variant="stack" :count="3" />
    <p v-else-if="error" role="alert" class="text-body text-destructive">The schedule could not be read: {{ error.message }}</p>
    <div v-else-if="evenings.length === 0" class="space-y-3 rounded-lg border bg-card px-4 py-8 text-center">
      <p class="text-body italic text-muted-foreground">
        Nothing is scheduled. Set a regular rhythm, or ask the party about an evening.
      </p>
      <div class="flex flex-wrap justify-center gap-2">
        <AppButton variant="primary" size="sm" :icon="IconAddEvent" label="Schedule a session" @click="emit('schedule')" />
        <AppButton to="/sessions/rhythm" variant="outline" size="sm" :icon="IconRepeat" label="Set a rhythm" />
      </div>
    </div>
    <div v-else class="space-y-2">
      <template v-for="evening in evenings" :key="evening.key">
        <p v-if="evening.skipped" class="flex flex-wrap items-center gap-2 px-1 text-caption text-muted-foreground">
          <span class="line-through">{{ formatStartDay(evening.date) }}</span>
          <span>· skipped</span>
          <AppButton variant="subtle" size="xs" :icon="IconUndo" label="Restore" tooltip="Bring the regular evening back" :disabled="busy" @click="restore(evening)" />
        </p>
        <SessionPlanRow
          v-else-if="evening.status !== 'regular' && evening.session"
          :session="evening.session"
          :date="evening.date"
          :can-start="canStart(evening)"
          :busy="busy"
          @start="openStart(evening)"
          @confirm="confirmPlan(evening.session)"
          @cancel="cancelPlan(evening.session)"
        />
        <RegularEveningRow
          v-else
          :evening="evening"
          :rhythm-title="cadence?.title ?? 'Session'"
          :when-label="whenLabel(evening)"
          :absent-names="absentNames(evening.date)"
          :player-count="players.length"
          :can-start="canStart(evening)"
          :busy="busy"
          @start="openStart(evening)"
          @move="(to) => moveEvening(evening, to)"
          @cancel="cancelEvening(evening)"
          @rename="(title) => renameEvening(evening, title)"
        />
      </template>
    </div>

    <!-- In the section so the page has no second root for it to hang from. -->
    <SessionStartDialog v-model:open="startOpen" :preselect="startKey" :pending="pending" @confirm="confirmStart" />
  </SessionsSection>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import SessionStartDialog from "@/components/layout/SessionStartDialog.vue";
import SessionPlanRow from "@/components/sessions/SessionPlanRow.vue";
import SessionsSection from "@/components/sessions/SessionsSection.vue";
import RegularEveningRow from "@/components/sessions/schedule/RegularEveningRow.vue";
import { sendCampaignAnnouncement } from "@/composables/campaign/useCampaignBroadcast";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { notifySessionScheduled } from "@/composables/campaign/useEmailNotify";
import type { StartSessionOptions } from "@/composables/campaign/useCampaignSession";
import { useLocalToday } from "@/composables/calendar/useLocalToday";
import {
  useAllCampaignSessions,
  useDeleteCampaignSession,
  useMarkSessionPlayed,
  useScheduleSession,
  useUpdateCampaignSession,
} from "@/composables/sessions/useCampaignSessions";
import { useSessionActions } from "@/composables/sessions/useSessionActions";
import { useSessionAbsences, useSessionCadence, useSetEveningSkipped } from "@/composables/sessions/useSessionSchedule";
import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { IconAddEvent, IconRepeat, IconUndo } from "@/lib/icons";
import { toDateAndTime } from "@/lib/sessions/pickedDateTime";
import {
  addDays,
  missedSessions,
  renameWrite,
  renamedEveningInsert,
  scheduledEvenings,
  sessionTimeRange,
  type ScheduledEvening,
} from "@/lib/sessions/sessionSchedule";
import { formatStartDay, pickStartTarget } from "@/lib/sessions/startTarget";
import { useCampaignStore } from "@/stores/campaign";
import type { SessionPlanRow as PlanData } from "@/types/session.types";

/**
 * The Upcoming band of the Sessions timeline (#1437 n4): planned sessions and the regular evenings the rhythm
 * computes, soonest first, with everything the DM does to one of them. It owns the writes (confirm, move, rename,
 * cancel, restore, "we played it") and the start dialog, so the page only lays the bands out. `schedule` asks the
 * page to open the schedule dialog from the empty state.
 */
const emit = defineEmits<{ schedule: [] }>();

/** How far ahead the band looks, and how many evenings it lists. */
const HORIZON_DAYS = 60;
const LIMIT = 8;

const campaign = useCampaignStore();
const toast = useToast();
const { confirm } = useConfirm();
const today = useLocalToday();

const { data: rows, isLoading: rowsLoading, error } = useAllCampaignSessions();
const { data: cadence, isLoading: cadenceLoading } = useSessionCadence();
const { data: absences } = useSessionAbsences();
const { data: members } = useCampaignMembers();
const scheduling = useScheduleSession();
const updating = useUpdateCampaignSession();
const deleting = useDeleteCampaignSession();
const marking = useMarkSessionPlayed();
const skipping = useSetEveningSkipped();
const { pending, startSession, isRunning } = useSessionActions();

const isLoading = computed(() => rowsLoading.value || cadenceLoading.value);
const busy = computed(
  () => scheduling.isPending.value || updating.isPending.value || deleting.isPending.value || marking.isPending.value || skipping.isPending.value,
);

const players = computed(() => (members.value ?? []).filter((m) => m.role === "player"));
const missed = computed(() => missedSessions(rows.value ?? [], today.value));
const evenings = computed(() =>
  scheduledEvenings(cadence.value, rows.value ?? [], today.value, addDays(today.value, HORIZON_DAYS), LIMIT, true),
);

// ── Start ───────────────────────────────────────────────────────────────────

const startOpen = ref(false);
/** The candidate the dialog opens on: the evening whose Start was pressed. */
const startKey = ref<string | null>(null);
const startKeys = computed(
  () => new Set(pickStartTarget({ rows: rows.value ?? [], cadence: cadence.value, today: today.value }).candidates.map((c) => c.key)),
);

/** The candidate key an evening would start as: its own row, or the regular evening's date. */
function keyOf(evening: ScheduledEvening): string {
  return evening.session ? evening.session.id : `cadence:${evening.date}`;
}

/**
 * Every evening Start can begin carries its own Start (#1437 review): every plan row, proposed or confirmed, and a
 * regular evening of today or yesterday. Starting a proposed one confirms it.
 */
function canStart(evening: ScheduledEvening): boolean {
  // The database holds one open session per campaign and Start would only answer with it: no row offers Start
  // while one runs. The Now card is the way back to the running session.
  if (isRunning.value) return false;
  return startKeys.value.has(keyOf(evening));
}

function openStart(evening: ScheduledEvening) {
  startKey.value = keyOf(evening);
  startOpen.value = true;
}

async function confirmStart(options: StartSessionOptions) {
  startOpen.value = false;
  await startSession(options);
}

// ── Labels ──────────────────────────────────────────────────────────────────

function planLabel(row: Pick<PlanData, "number" | "title">): string {
  const parts = [row.number === null ? null : `Session ${row.number}`, row.title];
  return parts.filter((p): p is string => p !== null && p !== "").join(" · ") || "No title";
}

function whenLabel(evening: ScheduledEvening): string {
  const time = sessionTimeRange(evening);
  return time ? `${formatStartDay(evening.date)} · ${time}` : formatStartDay(evening.date);
}

function absentNames(date: string): string[] {
  const out = new Set((absences.value ?? []).filter((a) => a.absent_on === date).map((a) => a.user_id));
  return players.value.filter((m) => out.has(m.user_id)).map((m) => m.display_name || "(unnamed)");
}

// ── Writes ──────────────────────────────────────────────────────────────────

async function attempt(work: () => Promise<void>) {
  try {
    await work();
  } catch (cause) {
    toast.error(toast.fromError(cause));
  }
}

function played(row: PlanData) {
  return attempt(async () => {
    await marking.mutateAsync({ id: row.id, scheduled_on: row.scheduled_on });
  });
}

function removeMissed(row: PlanData) {
  return attempt(async () => {
    const ok = await confirm("It leaves the schedule. Nothing was played, so nothing else changes.", {
      title: `Remove ${planLabel(row)}?`,
      confirmLabel: "Remove",
    });
    if (ok) await deleting.mutateAsync(row.id);
  });
}

function confirmPlan(row: PlanData) {
  return attempt(async () => {
    await updating.mutateAsync({ id: row.id, update: { schedule_status: "confirmed" } });
  });
}

/**
 * Cancelling a one-off deletes it. A session that stood in for a regular evening (moved) cancels that evening too:
 * its date goes onto the rhythm's skipped dates, after the delete, so a delete that is refused leaves the evening
 * as it was rather than skipped with its session still standing (#1437 review). The regular evening may show for a
 * moment between the two writes; that is the lesser wrong.
 */
function cancelPlan(row: PlanData) {
  return attempt(async () => {
    const rhythm = cadence.value ?? null;
    const replaced = rhythm !== null ? row.replaces_date : null;
    const ok = await confirm(
      replaced !== null
        ? "The regular evening it replaced is cancelled too. You can bring that evening back from the schedule."
        : "Players will no longer see it. Nobody is emailed.",
      { title: `Cancel ${planLabel(row)}?`, confirmLabel: "Cancel session" },
    );
    if (!ok) return;
    await deleting.mutateAsync(row.id);
    if (rhythm !== null && replaced !== null) await skipping.mutateAsync({ cadence: rhythm, date: replaced, skipped: true });
  });
}

// Cancelling stays quiet: an in-app announcement, no email.
function cancelEvening(evening: ScheduledEvening) {
  return attempt(async () => {
    const cid = campaign.activeCampaignId;
    if (!cid || !cadence.value) return;
    const ok = await confirm("Nobody is emailed; players see it in the app. You can bring the evening back from the schedule.", {
      title: `Cancel ${formatStartDay(evening.date)}?`,
      confirmLabel: "Cancel evening",
    });
    if (!ok) return;
    await skipping.mutateAsync({ cadence: cadence.value, date: evening.date, skipped: true });
    void sendCampaignAnnouncement(cid, `📅 No session on ${formatStartDay(evening.date)}`);
  });
}

function restore(evening: ScheduledEvening) {
  return attempt(async () => {
    if (!cadence.value) return;
    await skipping.mutateAsync({ cadence: cadence.value, date: evening.date, skipped: false });
  });
}

// A regular evening is moved by planning the new date, which goes to the players like any plan; `replaces_date`
// takes the original evening off the rhythm. A renamed evening already has its row (one per evening), so the move
// becomes that row and the name goes with it.
function moveEvening(evening: ScheduledEvening, to: Date) {
  return attempt(async () => {
    const cid = campaign.activeCampaignId;
    if (!cid) return;
    const { date, time } = toDateAndTime(to);
    const moved = evening.session
      ? await updating.mutateAsync({ id: evening.session.id, update: { schedule_status: "proposed", scheduled_on: date, scheduled_time: time } })
      : await scheduling.mutateAsync({
          title: evening.title,
          scheduled_on: date,
          scheduled_time: time,
          duration_minutes: evening.durationMinutes,
          schedule_status: "proposed",
          replaces_date: evening.date,
        });
    void sendCampaignAnnouncement(
      cid,
      `📅 ${moved.title ?? "Session"} moved from ${formatStartDay(evening.date)} to ${formatStartDay(date)}`,
    );
    notifySessionScheduled(moved.id);
  });
}

// Naming one evening is not a planning change: nobody is emailed or told, and the evening stays regular.
function renameEvening(evening: ScheduledEvening, title: string) {
  return attempt(async () => {
    if (!cadence.value) return;
    const write = renameWrite(evening, title, cadence.value);
    if (write.kind === "create") await scheduling.mutateAsync(renamedEveningInsert(evening, write.title));
    else if (write.kind === "update") await updating.mutateAsync({ id: write.id, update: { title: write.title } });
    else if (write.kind === "delete") await deleting.mutateAsync(write.id);
  });
}
</script>
