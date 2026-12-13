<template>
  <DashboardWidget
    title="Sessions"
    to="/sessions"
    action-label="The log →"
    :loading="log === undefined"
    max-height="none"
  >
    <div class="divide-y">
      <div class="flex items-center justify-between gap-3 px-4 py-3">
        <div class="min-w-0">
          <p class="widget-rubric">Next</p>
          <template v-if="running">
            <p class="truncate text-heading-xs font-semibold text-foreground">
              {{ sessionShortLabel(running) }} · {{ elapsed }}
            </p>
            <StaleSessionNotice v-if="stale && running.started_at" :started-at="running.started_at" @end="endOpen = true" />
          </template>
          <template v-else-if="next">
            <p class="truncate text-heading-xs font-semibold text-foreground">{{ next.title ?? "No title" }}</p>
            <p class="text-caption text-muted-foreground">{{ nextWhen }}</p>
          </template>
          <p v-else class="text-body italic text-muted-foreground">No date on the calendar yet.</p>
        </div>
        <AppButton v-if="running" variant="outline" size="sm" label="End" :disabled="pending" @click="endSession" />
        <AppButton v-else variant="live" size="sm" :disabled="pending" :label="startLabel" @click="startOpen = true" />
      </div>

      <div v-if="last" class="px-4 py-3">
        <p class="widget-rubric">Last time</p>
        <RouterLink :to="`/sessions/${last.id}`" class="block hover:text-primary">
          <p class="truncate text-heading-xs font-semibold text-foreground">{{ sessionLabel(last) }}</p>
        </RouterLink>
        <p v-if="lastRecap" class="text-caption text-muted-foreground line-clamp-3">{{ lastRecap }}</p>
        <p v-else class="text-caption italic text-muted-foreground">No recap written.</p>
      </div>

      <ul v-if="gaps.length > 0 || (unsorted ?? 0) > 0" class="space-y-1.5 px-4 py-3">
        <li v-for="gap in gaps" :key="gap.id" class="flex items-baseline justify-between gap-2 text-body">
          <span class="min-w-0 truncate"><span class="text-tone-caution">◆</span> {{ sessionShortLabel(gap) }} has no recap yet</span>
          <AppButton :to="sessionNoteRoute(gap.id)" variant="link" size="inline-xs" label="Write" />
        </li>
        <li v-if="(unsorted ?? 0) > 0" class="flex items-baseline justify-between gap-2 text-body">
          <span class="min-w-0 truncate">
            <span class="text-tone-caution">◆</span> {{ countOf(unsorted ?? 0, "thing", "things") }} learned outside any session
          </span>
          <AppButton to="/sessions/unsorted" variant="link" size="inline-xs" label="Sort" />
        </li>
      </ul>
    </div>

    <SessionQuickLine v-if="target" :session="target" />

    <SessionEndDialog :open="endOpen" :pending="pending" @recap="endWithRecap" @plain="endPlain" @keep="endOpen = false" />

    <!-- Inside the widget so the template has one root: the grid's `lg:row-span-2` class lands on the card. -->
    <SessionStartDialog v-model:open="startOpen" :pending="pending" @confirm="confirmStart" />
  </DashboardWidget>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";
import { useIntervalFn, useNow } from "@vueuse/core";
import DashboardWidget from "@/components/dashboard/DashboardWidget.vue";
import SessionQuickLine from "@/components/dashboard/widgets/SessionQuickLine.vue";
import SessionEndDialog from "@/components/sessions/live/SessionEndDialog.vue";
import StaleSessionNotice from "@/components/sessions/live/StaleSessionNotice.vue";
import SessionStartDialog from "@/components/layout/SessionStartDialog.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { formatSessionElapsed, type StartSessionOptions } from "@/composables/campaign/useCampaignSession";
import { useEndRunningSession } from "@/composables/sessions/useEndRunningSession";
import { isStaleSession } from "@/lib/sessions/staleSession";
import { useSessionActions } from "@/composables/sessions/useSessionActions";
import { useAllCampaignSessions, useCampaignSessions } from "@/composables/sessions/useCampaignSessions";
import { useUnsortedCount } from "@/composables/sessions/useSessionFacts";
import { useSessionCadence } from "@/composables/sessions/useSessionSchedule";
import { useLocalToday } from "@/composables/calendar/useLocalToday";
import { useSessionRecap } from "@/composables/notes/useNotes";
import { pickNextSession, sessionTimeRange } from "@/lib/sessions/sessionSchedule";
import { pickStartTarget } from "@/lib/sessions/startTarget";
import { sessionLabel, sessionShortLabel } from "@/lib/sessions/sessionLabel";
import {
  continuableSession,
  continueLabel,
  lastPlayedSession,
  prefersContinue,
} from "@/lib/sessions/sessionPrefill";
import {
  countOf,
  isRunningSession,
  quickNoteTarget,
  sessionsWithoutNotes,
} from "@/lib/sessions/sessionLog";
import { sessionNoteRoute } from "@/lib/sessions/sessionRoutes";
import { extractTiptapText } from "@/lib/utils";

/**
 * The Sessions widget (#985), which replaces "Last session". It answers the
 * three questions around a session in one card: what is next (and start it, or
 * end the one running), what happened last time, and which evenings still have
 * no notes. The quick line beneath adds to the running session's note.
 */
const { data: log } = useCampaignSessions();
const { data: allRows } = useAllCampaignSessions();
const { data: cadence } = useSessionCadence();
const { data: unsorted } = useUnsortedCount();
const { pending, startSession, endSession } = useSessionActions();
const today = useLocalToday();
const now = useNow({ scheduler: (cb) => useIntervalFn(cb, 60_000) });

const startOpen = ref(false);
const { endOpen, endPlain, endWithRecap } = useEndRunningSession();

const running = computed(() => (log.value ?? []).find(isRunningSession) ?? null);
const stale = computed(() => isStaleSession(running.value?.started_at ?? null, now.value.getTime()));
const last = computed(() => lastPlayedSession(log.value ?? []));
const target = computed(() => quickNoteTarget(log.value ?? []));
const next = computed(() => pickNextSession(cadence.value, allRows.value ?? [], today.value));

const gaps = computed(() => sessionsWithoutNotes(log.value ?? []).slice(0, 2));

const elapsed = computed(() => formatSessionElapsed(running.value?.started_at ?? null, now.value.getTime()));
// Says what the dialog will default to: continuing tonight's session after a
// break (#1058), starting the scheduled session by name (#1437 t8), otherwise the next one.
const startLabel = computed(() => {
  const continuable = continuableSession(log.value ?? []);
  if (continuable && prefersContinue(continuable, now.value.getTime())) return continueLabel(continuable);
  const pick = pickStartTarget({ rows: allRows.value ?? [], cadence: cadence.value, today: today.value }).default;
  if (pick.kind === "session" && pick.title) return `Start ${pick.title}`;
  return pick.number === null ? "Start session" : `Start session ${pick.number}`;
});

const nextWhen = computed(() => {
  const p = next.value;
  if (!p) return "";
  const day = new Date(`${p.date}T12:00:00`).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const time = sessionTimeRange(p);
  return time ? `${day} · ${time}` : day;
});

// Only the last session's recap is read, not every note's prose.
const { data: recapNote } = useSessionRecap(computed(() => last.value?.recap_note_id));
const lastRecap = computed(() => (recapNote.value ? extractTiptapText(recapNote.value.content, 220) : ""));

async function confirmStart(options: StartSessionOptions) {
  startOpen.value = false;
  await startSession(options);
}
</script>

<style scoped>
.widget-rubric {
  margin: 0 0 0.125rem;
  font-family: "Cinzel", Georgia, serif;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--live-ink, var(--primary));
}
</style>
