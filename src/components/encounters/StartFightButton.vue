<template>
  <AppButton variant="live" :size="size" label="Start fight" :loading="busy" @click="onClick" />
  <StartFightSheet
    :open="open"
    :encounter-name="encounterName"
    :pref="remembered"
    :already-live="alreadyLive"
    @close="open = false"
    @confirm="onConfirm"
  />
</template>

<script setup lang="ts">
/**
 * "Start fight" wherever a fight is started (#1437): a click asks in the sheet, Shift-click takes the campaign's
 * remembered answers. A parent that listens for `start` runs the fight itself; otherwise this opens the runner.
 */
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import type { ButtonVariants } from "@/components/common/controls/appButtonVariants";
import StartFightSheet from "@/components/encounters/StartFightSheet.vue";
import {
  defaultStartFightPref,
  planStart,
  rememberedPref,
  startQuery,
  type StartFightContext,
  type StartFightPref,
  type StartPlan,
} from "@/lib/encounters/startFight";
import { useCampaignStore } from "@/stores/campaign";
import { useAppUiStore } from "@/stores/ui/app";
import { useEncountersUiStore } from "@/stores/ui/encounters";

const {
  encounterId,
  encounterName,
  size,
  prepare,
  alreadyLive = false,
  onStart,
} = defineProps<{
  encounterId: string;
  encounterName: string;
  size?: ButtonVariants["size"];
  /** Awaited before starting, for a builder that saves first. The id to start, or null to abort. */
  prepare?: () => Promise<string | null>;
  alreadyLive?: boolean;
  /** `@start`. A prop and not an emit, so the button knows whether anyone listens. */
  onStart?: (plan: StartPlan, encounterId: string) => void | Promise<void>;
}>();

const router = useRouter();
const campaign = useCampaignStore();
const appUi = useAppUiStore();
const ui = useEncountersUiStore();

const open = ref(false);
const busy = ref(false);
const remembered = computed(() =>
  campaign.activeCampaignId ? ui.startFightPrefFor(campaign.activeCampaignId).value : defaultStartFightPref(),
);

function context(): StartFightContext {
  return { hasCampaign: !!campaign.activeCampaignId, sessionRunning: appUi.sessionRunning, alreadyLive };
}

function onClick(event: MouseEvent) {
  // The second click of a double click is the same request, not another one.
  if (event.detail > 1) return;
  if (event.shiftKey) void start(planStart(remembered.value, context()));
  else open.value = true;
}

function onConfirm(choice: StartFightPref) {
  // The sheet stays clickable while it animates out.
  if (!open.value) return;
  open.value = false;
  const now = context();
  const campaignId = campaign.activeCampaignId;
  if (campaignId) ui.startFightPrefFor(campaignId).value = rememberedPref(remembered.value, choice, now);
  void start(planStart(choice, { ...now, chosenNow: true }));
}

async function start(plan: StartPlan) {
  if (busy.value) return;
  busy.value = true;
  try {
    const id = prepare ? await prepare() : encounterId;
    if (id === null) return;
    if (onStart) await onStart(plan, id);
    else await router.push({ path: `/encounters/${id}/run`, query: startQuery(plan) });
  } finally {
    busy.value = false;
  }
}
</script>
