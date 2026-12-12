<template>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-card px-4 py-3">
    <IconCalendar class="h-4 w-4 shrink-0" :class="session.schedule_status === 'confirmed' ? 'text-elven-green' : 'text-primary'" aria-hidden="true" />
    <div class="min-w-0 flex-1 basis-48">
      <p class="text-heading-xs font-semibold" :class="hasLabel ? 'text-foreground' : 'italic text-muted-foreground'">
        {{ label }}
        <AppButton
          as="span"
          variant="tinted"
          size="xs"
          :tone="session.schedule_status === 'confirmed' ? 'success' : 'caution'"
          :label="session.schedule_status === 'confirmed' ? 'Confirmed' : 'Proposed'"
          class="ml-1 align-middle"
        />
      </p>
      <p class="text-caption text-muted-foreground">{{ when }}</p>
      <p v-if="session.replaces_date" class="text-caption text-muted-foreground">
        Moved from {{ formatStartDay(session.replaces_date) }}
      </p>
    </div>

    <div class="flex items-center gap-2">
      <SessionRsvpList compact :session-id="session.id" :date="date" />
      <AppButton
        v-if="tally.total > 0"
        as="span"
        size="xs"
        :variant="tally.yes >= (session.min_attendance ?? 1) ? 'tinted' : 'chip'"
        tone="success"
        :label="`${tally.yes}/${tally.total}`"
        :tooltip="`${tally.yes} of ${tally.total} said yes`"
      />
    </div>

    <div class="flex shrink-0 items-center gap-1">
      <AppButton v-if="canStart" variant="live" size="xs" label="Start" :disabled="busy" @click="emit('start')" />
      <AppButton
        v-if="session.schedule_status === 'proposed'"
        variant="tinted"
        tone="success"
        emphasis="soft"
        size="xs"
        :icon="IconCheck"
        label="Confirm"
        :disabled="busy"
        @click="emit('confirm')"
      />
      <AppButton :to="`/sessions/${session.id}`" variant="ghost" size="icon-xs" :icon="IconEdit" tooltip="Edit this session" />
      <AppButton
        variant="ghost"
        size="icon-xs"
        class="hover:text-destructive"
        :icon="IconRemoveEvent"
        :tooltip="session.replaces_date ? 'Cancel this evening' : 'Cancel this session'"
        :disabled="busy"
        @click="emit('cancel')"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SessionRsvpList from "@/components/sessions/SessionRsvpList.vue";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { useAllSessionAvailability } from "@/composables/sessions/useSessionSchedule";
import { IconCalendar, IconCheck, IconEdit, IconRemoveEvent } from "@/lib/icons";
import { rsvpTally, sessionTimeRange } from "@/lib/sessions/sessionSchedule";
import { formatStartDay } from "@/lib/sessions/startTarget";
import type { SessionPlanRow as PlanData } from "@/types/session.types";

/**
 * One planned session on the Sessions timeline (#1437 n4): its name, its day and time, who has said yes, and what
 * the DM can do with it. Start is offered only on the one row Start would begin (`canStart`, from
 * `pickStartTarget`), so two rows never both look like "the" evening. Everything is an event: the page owns the
 * writes, the confirm dialog and the announcements.
 */
const { session, date, canStart = false, busy = false } = defineProps<{
  session: PlanData;
  /** The evening's "YYYY-MM-DD" (`scheduled_on`, which a planned row always has). */
  date: string;
  canStart?: boolean;
  busy?: boolean;
}>();

const emit = defineEmits<{ start: []; confirm: []; cancel: [] }>();

const { data: members } = useCampaignMembers();
const { data: availability } = useAllSessionAvailability();
const playerCount = computed(() => (members.value ?? []).filter((m) => m.role === "player").length);
const tally = computed(() => rsvpTally(availability.value ?? [], session.id, playerCount.value));

// "Session 12 · The Mere", "Session 12", "The Mere", or the placeholder.
const label = computed(() => {
  const parts = [session.number === null ? null : `Session ${session.number}`, session.title];
  return parts.filter((p): p is string => p !== null && p !== "").join(" · ") || "No title";
});
const hasLabel = computed(() => session.number !== null || (session.title ?? "") !== "");

const when = computed(() => {
  const time = sessionTimeRange({ time: session.scheduled_time, durationMinutes: session.duration_minutes });
  return time ? `${formatStartDay(date)} · ${time}` : formatStartDay(date);
});
</script>
