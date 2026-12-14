<template>
  <AppModal :open="open" size="sm" @close="emit('update:open', false)">
    <ModalHeader
      title="Schedule a session"
      subtitle="Players see it on the Hearth and in their calendar the moment you add it."
      :icon="IconAddEvent"
      tone="primary"
    />
    <form class="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4" @submit.prevent="onSubmit">
      <SegmentedControl v-model="draft.status" :options="STATUS_OPTIONS" block aria-label="Ask the party or settle it" />
      <p class="text-caption text-muted-foreground">
        {{
          draft.status === "proposed"
            ? "Proposed: the party is asked, and the evening stays free in their calendars until you confirm."
            : "Confirmed: the evening is on."
        }}
      </p>

      <div class="space-y-1.5">
        <label for="plan-when" class="text-label-lg font-semibold text-foreground">Day and time</label>
        <VueDatePicker
          v-model="draft.when"
          :input-attrs="{ id: 'plan-when' }"
          :teleport="true"
          :min-date="minDate"
          :time-config="{ startTime: { hours: 19, minutes: 0 } }"
          placeholder="Pick a day and time…"
          class="grimoire-datepicker"
        />
      </div>

      <div class="grid gap-3 sm:grid-cols-[6rem_minmax(0,1fr)]">
        <div class="space-y-1.5">
          <label for="plan-number" class="text-label-lg font-semibold text-foreground">Number</label>
          <AppInput id="plan-number" v-model.number="draft.number" type="number" min="1" size="md" placeholder="None" block />
        </div>
        <div class="space-y-1.5">
          <label for="plan-title" class="text-label-lg font-semibold text-foreground">Title</label>
          <AppInput id="plan-title" v-model="draft.title" size="md" placeholder="No title" block />
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div class="space-y-1.5">
          <label for="plan-hours" class="text-label-lg font-semibold text-foreground">Length (hours)</label>
          <AppInput id="plan-hours" v-model.number="draft.hours" type="number" min="0.5" step="0.5" size="md" block />
        </div>
        <div class="space-y-1.5">
          <label for="plan-min" class="text-label-lg font-semibold text-foreground">At least</label>
          <AppInput id="plan-min" v-model.number="draft.minAttendance" type="number" min="1" :max="playerCount || 10" size="md" block />
        </div>
      </div>

      <div class="space-y-1.5">
        <label for="plan-note" class="text-label-lg font-semibold text-foreground">
          Note <span class="font-normal text-muted-foreground">(optional)</span>
        </label>
        <AppInput id="plan-note" v-model="draft.note" size="md" placeholder="Bring snacks…" block />
      </div>
    </form>
    <div class="flex shrink-0 justify-end gap-2 px-5 pb-5">
      <AppButton variant="subtle" size="sm" label="Cancel" @click="emit('update:open', false)" />
      <AppButton variant="primary" size="sm" :disabled="draft.when === null || scheduling.isPending.value" label="Schedule" @click="onSubmit" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { VueDatePicker } from "@vuepic/vue-datepicker";
import "@/assets/vendor/datepicker.css";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { sendCampaignAnnouncement } from "@/composables/campaign/useCampaignBroadcast";
import { notifySessionScheduled } from "@/composables/campaign/useEmailNotify";
import { useScheduleSession } from "@/composables/sessions/useCampaignSessions";
import { useToast } from "@/composables/useToast";
import { IconAddEvent } from "@/lib/icons";
import { emptyPlanDraft, planInsertFrom, type PlanDraft } from "@/lib/sessions/planDraft";
import { sessionTimeRange } from "@/lib/sessions/sessionSchedule";
import { formatStartDay } from "@/lib/sessions/startTarget";
import { useCampaignStore } from "@/stores/campaign";

/**
 * The "Schedule a session" form (#1437 n4): the old "Add proposed date" form with an optional number and a choice
 * between asking the party (proposed) and settling it (confirmed). It saves itself: the row, the chat
 * announcement and the email to the players, which is why the announcement and the email live here.
 */
const { open } = defineProps<{ open: boolean }>();
const emit = defineEmits<{ "update:open": [value: boolean] }>();

const STATUS_OPTIONS: SegmentedOption<PlanDraft["status"]>[] = [
  { value: "proposed", label: "Propose" },
  { value: "confirmed", label: "Confirm" },
];

const campaign = useCampaignStore();
const toast = useToast();
const scheduling = useScheduleSession();
const { data: members } = useCampaignMembers();
const playerCount = computed(() => (members.value ?? []).filter((m) => m.role === "player").length);

const draft = ref<PlanDraft>(emptyPlanDraft());

// Fresh each time it opens: a day picked for the last one must not outlive it.
watch(
  () => open,
  (isOpen) => {
    if (isOpen) draft.value = emptyPlanDraft();
  },
  { immediate: true },
);

// Earliest selectable DATE is the start of today. It must be date-only (00:00): a `new Date()` with the current
// time makes VueDatePicker clamp the time of day to that minimum on today's date, which pins fresh picks to the
// current hour late at night and fights manual time selection.
const minDate = computed(() => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
});

async function onSubmit() {
  const cid = campaign.activeCampaignId;
  const input = planInsertFrom(draft.value);
  if (!cid || input === null) return;
  try {
    const created = await scheduling.mutateAsync(input);
    const day = formatStartDay(input.scheduled_on);
    const time = sessionTimeRange({ time: input.scheduled_time ?? null, durationMinutes: null });
    const name = created.title ?? (created.number === null ? "Session" : `Session ${created.number}`);
    void sendCampaignAnnouncement(
      cid,
      `📅 ${input.schedule_status === "proposed" ? "Session date proposed" : "Session scheduled"}: ${name} · ${time ? `${day} · ${time}` : day}`,
    );
    notifySessionScheduled(created.id);
    emit("update:open", false);
  } catch (cause) {
    toast.error(toast.fromError(cause, "The session could not be scheduled"));
  }
}
</script>
