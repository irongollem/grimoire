<template>
  <header class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-4 py-2">
    <AppButton
      variant="ghost"
      size="sm"
      class="min-w-0 max-w-[16rem]"
      :icon="IconChevronLeft"
      :label="back.label"
      :to="back.to"
      data-testid="runner-back"
    />
    <h1 class="min-w-0 max-w-[16rem] truncate text-heading-sm font-bold text-foreground">{{ store.encounterName }}</h1>
    <span class="h-6 w-px bg-border" aria-hidden="true"></span>

    <div class="flex items-center gap-2">
      <AppButton
        variant="outline"
        size="sm"
        :icon="IconChevronLeft"
        aria-label="Previous turn"
        :tooltip="store.canPrevTurn ? undefined : FIRST_TURN_NOTE"
        :disabled="store.busy || !store.canPrevTurn"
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
      <LookUpButton testid="runner-lookup" />
      <RunnerWhoIsHere :heroes="heroes" :test-run="testRun" />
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
 * The runner's bar for a fight with no battle map (#1437 t10): back, the turn controls, then who is here, More and,
 * apart from everything, End Combat. With a map the Play screen's bar (`play/PlayBar.vue`) takes its place.
 */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import OverflowMenu from "@/components/common/overlays/OverflowMenu.vue";
import { IconChevronLeft, IconChevronRight, IconFlag } from "@/lib/icons";
import LookUpButton from "@/components/lookup/LookUpButton.vue";
import { useRunnerBack } from "@/composables/encounters/useRunnerBack";
import { FIRST_TURN_NOTE } from "@/lib/encounters/runnerBack";
import { runnerMoreItems } from "@/lib/encounters/runnerMenu";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { ComplicationMode } from "@/ai/useComplicationGeneration";
import RunnerWhoIsHere from "./RunnerWhoIsHere.vue";
import TurnTimer from "./TurnTimer.vue";

const {
  encounterId,
  heroes,
  testRun,
  canGenerate,
  turnTimerSeconds,
  turnResetKey,
  battleMapReason,
} = defineProps<{
  encounterId: string;
  /** The heroes in the fight, for "who is here". */
  heroes: InstanceType<typeof RunnerWhoIsHere>["$props"]["heroes"];
  /** A test run: no player can be in it. */
  testRun: boolean;
  /** The campaign's AI is on, so the complication and reinforcement generators are offered. */
  canGenerate: boolean;
  turnTimerSeconds: number | null;
  turnResetKey: string | number;
  /** Why this fight has no battle map. */
  battleMapReason: string;
}>();

const autopilot = defineModel<boolean>("autopilot", { required: true });
const emit = defineEmits<{
  generate: [mode: ComplicationMode];
  abandon: [];
  "end-fight": [];
  "reroll-initiative": [];
}>();

const store = useEncounterRunStore();
const back = useRunnerBack(() => encounterId);

const moreItems = computed(() =>
  runnerMoreItems({
    canGenerate,
    autopilot: autopilot.value,
    battleMapReason,
  }),
);

function onMore(key: string) {
  if (key === "autopilot") autopilot.value = !autopilot.value;
  else if (key === "reroll-initiative") emit("reroll-initiative");
  else if (key === "generate-complication") emit("generate", "complication");
  else if (key === "generate-reinforcements") emit("generate", "reinforcements");
  else if (key === "abandon") emit("abandon");
}
</script>
