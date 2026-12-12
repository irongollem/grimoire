<template>
  <header class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-4 py-2">
    <AppButton
      variant="ghost"
      size="sm"
      class="min-w-0 max-w-[16rem]"
      :icon="IconChevronLeft"
      :label="store.encounterName"
      :to="`/encounters/${encounterId}`"
    >
      <span class="truncate">{{ store.encounterName }}</span>
    </AppButton>
    <span class="h-6 w-px bg-border" aria-hidden="true"></span>

    <StartFightButton
      v-if="store.round === 0"
      :encounter-id="encounterId"
      :encounter-name="store.encounterName"
      size="sm"
      :already-live="isLive"
      @start="emit('start', $event)"
    />
    <div v-else class="flex items-center gap-2">
      <AppButton
        variant="outline"
        size="sm"
        :icon="IconChevronLeft"
        aria-label="Previous turn"
        :disabled="store.busy"
        @click="store.prevTurn()"
      />
      <span class="px-1 text-heading-sm font-bold text-foreground">Round {{ store.round }}</span>
      <AppButton
        variant="primary"
        size="sm"
        label="Next Turn"
        :icon-right="IconChevronRight"
        :loading="store.busy"
        @click="store.nextTurn()"
      />
      <TurnTimer v-if="turnTimerSeconds !== null" :seconds="turnTimerSeconds" :reset-key="turnResetKey" />
    </div>

    <ManualHelpLink page="encounter-runner" />

    <div class="ml-auto flex flex-wrap items-center gap-2">
      <!-- A status, not a control: stopping is in More. `go-live-btn` and `live-active` carry no style:
           scripts/promo waits on them. -->
      <span
        v-if="isLive"
        class="go-live-btn live-active rounded-md border border-border px-3 py-1 text-label-lg font-semibold text-ink-success"
      >● Live</span>
      <!-- The switch is in More, so the bar says while it is on. -->
      <span v-if="autopilot" class="text-label-lg text-muted-foreground" data-testid="runner-autopilot-on">Autopilot on</span>
      <OverflowMenu label="More combat actions" text="More" :items="moreItems" @select="onMore" />
      <span class="mx-1 h-6 w-px bg-border" aria-hidden="true"></span>
      <AppButton
        variant="tinted"
        tone="danger"
        emphasis="outline"
        size="sm"
        :icon="IconFlag"
        label="End Combat"
        @click="emit('end-fight')"
      />
    </div>
  </header>
</template>

<script setup lang="ts">
/**
 * The runner's bar for a fight with no battle map (#1437 t10): back, the turn controls, then the status, More and,
 * apart from everything, End Combat. With a map the Play screen's bar (`play/PlayBar.vue`) takes its place.
 */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import OverflowMenu from "@/components/common/overlays/OverflowMenu.vue";
import { IconChevronLeft, IconChevronRight, IconFlag } from "@/lib/icons";
import { runnerMoreItems } from "@/lib/encounters/runnerMenu";
import type { StartPlan } from "@/lib/encounters/startFight";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useAppUiStore } from "@/stores/ui/app";
import type { ComplicationMode } from "@/ai/useComplicationGeneration";
import StartFightButton from "./StartFightButton.vue";
import TurnTimer from "./TurnTimer.vue";

const {
  encounterId,
  isLive,
  goingLive,
  canGoLive,
  canGenerate,
  turnTimerSeconds,
  turnResetKey,
  battleMapReason,
} = defineProps<{
  encounterId: string;
  isLive: boolean;
  goingLive: boolean;
  /** A campaign is active, so there is a table to go live to. */
  canGoLive: boolean;
  /** The campaign's AI is on, so the complication and reinforcement generators are offered. */
  canGenerate: boolean;
  turnTimerSeconds: number | null;
  turnResetKey: string | number;
  /** Why this fight has no battle map. */
  battleMapReason: string;
}>();

const autopilot = defineModel<boolean>("autopilot", { required: true });
const emit = defineEmits<{
  start: [plan: StartPlan];
  "go-live": [];
  generate: [mode: ComplicationMode];
  abandon: [];
  "end-fight": [];
  "reroll-initiative": [];
}>();

const store = useEncounterRunStore();
const appUi = useAppUiStore();

const moreItems = computed(() =>
  runnerMoreItems({
    started: store.started,
    canShare: canGoLive,
    isLive,
    goingLive,
    startsSession: !appUi.sessionRunning,
    canGenerate,
    autopilot: autopilot.value,
    battleMapReason,
  }),
);

function onMore(key: string) {
  if (key === "autopilot") autopilot.value = !autopilot.value;
  else if (key === "reroll-initiative") emit("reroll-initiative");
  else if (key === "share") emit("go-live");
  else if (key === "generate-complication") emit("generate", "complication");
  else if (key === "generate-reinforcements") emit("generate", "reinforcements");
  else if (key === "abandon") emit("abandon");
}
</script>
