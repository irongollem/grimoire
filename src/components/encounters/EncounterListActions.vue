<template>
  <div class="flex items-center gap-2">
    <AppButton v-if="state.kind === 'live'" variant="live" size="md" :label="state.action" :to="runPath" />
    <AppButton
      v-else-if="state.kind === 'paused'"
      variant="live"
      size="md"
      :label="state.action"
      :loading="busy"
      @click="resume(state)"
    />
    <StartFightButton v-else-if="state.kind === 'idle'" size="md" :encounter-id="encounterId" :encounter-name="encounterName" />
    <AppButton
      variant="subtle"
      size="md"
      label="Edit"
      :icon="compact ? IconEdit : undefined"
      :collapse-label-on-mobile="compact"
      :to="`/encounters/${encounterId}?edit=true`"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * What an encounter offers from the list (#1437), the same on its card and its row. A locked one gets none.
 * One fight is live at a time: the live one is opened, a paused one is resumed, and resuming over a live
 * fight asks first and then moves the live flag (`make_live`) before it opens the runner.
 */
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import StartFightButton from "@/components/encounters/StartFightButton.vue";
import { useCampaignSession } from "@/composables/campaign/useCampaignSession";
import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { sendAlone } from "@/lib/encounters/fightWire";
import { fightCardState, type FightCardInput, type FightCardState } from "@/lib/encounters/liveFight";
import { IconEdit } from "@/lib/icons";

const { compact = false, ...props } = defineProps<{
  encounterId: string;
  encounterName: string;
  /** The round of a fight under way; null when there is none to resume. */
  round: number | null;
  live: boolean;
  testRun: boolean;
  /** The name of another fight that is live, or null. */
  otherLiveName: string | null;
  finished: boolean;
  /** A row has less room than a card: on a phone Edit is its icon alone. */
  compact?: boolean;
}>();

const router = useRouter();
const { confirm } = useConfirm();
const toast = useToast();
const { session } = useCampaignSession();
const busy = ref(false);

const runPath = computed(() => `/encounters/${props.encounterId}/run`);
const state = computed<FightCardState>(() => {
  const input: FightCardInput = {
    finished: props.finished,
    round: props.round,
    live: props.live,
    testRun: props.testRun,
    otherLiveName: props.otherLiveName,
  };
  return fightCardState(input);
});

async function resume(paused: Extract<FightCardState, { kind: "paused" }>) {
  if (busy.value) return;
  busy.value = true;
  try {
    // With no session open nothing can be shared (the same rule `start` follows: no session is a private run), so there is no live flag
    // to move: the fight just opens, and nothing else is paused, so nothing is asked either.
    const sessionId = session.value?.id;
    const movesTheLiveFlag = paused.makesLive && sessionId !== undefined;
    if (movesTheLiveFlag && paused.confirm !== null && !(await confirm(paused.confirm, { title: "Switch the live fight?", confirmLabel: "Pause and resume", danger: false }))) return;
    if (movesTheLiveFlag) {
      try {
        await sendAlone(props.encounterId, { type: "make_live", sessionId });
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : "Couldn't make this fight live.");
        return;
      }
    }
    await router.push(runPath.value);
  } finally {
    busy.value = false;
  }
}
</script>
