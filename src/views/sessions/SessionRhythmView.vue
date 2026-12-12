<template>
  <PageHeader title="Rhythm" description="The evenings you play on a schedule, and the calendar your players can subscribe to.">
    <template #actions>
      <AppButton to="/sessions" variant="ghost" size="sm" :icon="IconChevronLeft" label="Sessions" />
    </template>

    <div class="max-w-3xl space-y-6">
      <p v-if="error" role="alert" class="text-body text-destructive">The rhythm could not be read: {{ error.message }}</p>
      <CadenceEditor
        :cadence="cadence ?? null"
        :sessions="sessions ?? []"
        :today="today"
        :saving="saving.isPending.value"
        @save="saveCadence"
        @remove="removeCadence"
      />
      <CalendarSubscription :cadence="cadence ?? null" :sessions="sessions ?? []" />
    </div>
  </PageHeader>
</template>

<script setup lang="ts">
import { useRouter } from "vue-router";
import PageHeader from "@/components/common/list/PageHeader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import CadenceEditor from "@/components/sessions/schedule/CadenceEditor.vue";
import CalendarSubscription from "@/components/sessions/schedule/CalendarSubscription.vue";
import { useLocalToday } from "@/composables/calendar/useLocalToday";
import { useAllCampaignSessions } from "@/composables/sessions/useCampaignSessions";
import { useDeleteCadence, useSaveCadence, useSessionCadence } from "@/composables/sessions/useSessionSchedule";
import { useToast } from "@/composables/useToast";
import { IconChevronLeft } from "@/lib/icons";
import { useCampaignStore } from "@/stores/campaign";
import type { SessionCadenceInput } from "@/types/scheduling.types";

/**
 * The campaign's regular rhythm (#1213), which Settings → Scheduling used to hold: the rule that computes the
 * regular evenings, and the calendar feed they and the planned sessions go out on. The evenings themselves live
 * on the Sessions timeline.
 */
const campaign = useCampaignStore();
const router = useRouter();
const toast = useToast();
const today = useLocalToday();

const { data: cadence, error } = useSessionCadence();
const { data: sessions } = useAllCampaignSessions();
const saving = useSaveCadence();
const removing = useDeleteCadence();

async function saveCadence(input: SessionCadenceInput) {
  const cid = campaign.activeCampaignId;
  if (!cid) return;
  try {
    await saving.mutateAsync({ campaignId: cid, existingId: cadence.value?.id ?? null, input });
    // Back to the timeline, where the regular evenings it computes now stand (Post-Mutation Navigation).
    await router.push("/sessions");
  } catch (cause) {
    toast.error(toast.fromError(cause, "The rhythm could not be saved"));
  }
}

async function removeCadence() {
  if (!cadence.value) return;
  try {
    await removing.mutateAsync(cadence.value.id);
    await router.push("/sessions");
  } catch (cause) {
    toast.error(toast.fromError(cause, "The rhythm could not be removed"));
  }
}
</script>
