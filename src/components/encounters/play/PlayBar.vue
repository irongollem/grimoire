<template>
  <header class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-4 py-2">
    <!-- One press leaves the fight: where the DM came from, else the site it is fought in, else the list (never the builder). -->
    <AppButton
      variant="ghost"
      size="sm"
      :icon="IconChevronLeft"
      :label="back.label"
      :to="back.to"
      data-testid="play-back"
    />
    <h1 class="max-w-[16rem] truncate text-heading-sm font-bold text-foreground">{{ store.encounterName }}</h1>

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
      <span
        data-testid="play-round-chip"
        class="rounded-full border border-border bg-secondary px-3 py-1 text-label-lg font-semibold text-foreground"
      >
        Fighting · Round {{ store.round }}
      </span>
      <AppButton
        variant="primary"
        size="md"
        label="Next turn"
        :icon-right="IconChevronRight"
        :loading="store.busy"
        @click="store.nextTurn()"
      />
      <TurnTimer v-if="turnTimerSeconds !== null" :seconds="turnTimerSeconds" :reset-key="turnResetKey" />
    </div>

    <ManualHelpLink page="encounter-runner" />

    <div class="ml-auto flex flex-wrap items-center gap-2">
      <LookUpButton testid="play-lookup" />
      <RunnerWhoIsHere :heroes="heroes" :test-run="testRun" />
      <AppButton
        variant="outline"
        size="sm"
        :icon="IconMonitor"
        label="Table screen"
        tooltip="Open the table screen for this map in a new window (for the TV)"
        @click="emit('table-screen')"
      />
      <PlayViewMenu v-model="view" @reset-view="emit('reset-view')" />
      <span class="relative inline-flex">
        <AppButton variant="outline" size="sm" :icon="IconTool" label="Tools" @click="emit('tools')" />
        <span
          v-if="toolsBadge > 0"
          data-testid="tools-badge"
          class="pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-eyebrow font-bold text-primary-foreground"
        >{{ toolsBadge }}</span>
      </span>
      <OverflowMenu label="More combat actions" text="More" :items="moreItems" @select="onMore" />

      <span class="mx-1 h-6 w-px bg-border" aria-hidden="true"></span>

      <AppButton
        variant="tinted"
        tone="danger"
        emphasis="outline"
        size="sm"
        :icon="IconFlag"
        label="End fight"
        @click="emit('end-fight')"
      />
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import OverflowMenu from "@/components/common/overlays/OverflowMenu.vue";
import { runnerMoreItems } from "@/lib/encounters/runnerMenu";
import { IconChevronLeft, IconChevronRight, IconFlag, IconMonitor, IconTool } from "@/lib/icons";
import LookUpButton from "@/components/lookup/LookUpButton.vue";
import { useRunnerBack } from "@/composables/encounters/useRunnerBack";
import { FIRST_TURN_NOTE } from "@/lib/encounters/runnerBack";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { ComplicationMode } from "@/ai/useComplicationGeneration";
import TurnTimer from "../TurnTimer.vue";
import RunnerWhoIsHere from "../RunnerWhoIsHere.vue";
import PlayViewMenu from "./PlayViewMenu.vue";
import type { PlayViewState } from "./playTypes";

/**
 * The Play screen's bar (#1125 frame 10): where we are and the turn controls, then the few things a
 * DM reaches for mid-fight and, apart from everything, End fight (#1437 t10). The rest is in the View
 * menu, the Tools sheet or More.
 */
const { encounterId, heroes, testRun, canGenerate, turnTimerSeconds, turnResetKey } = defineProps<{
  encounterId: string;
  /** The heroes in the fight, for "who is here". */
  heroes: InstanceType<typeof RunnerWhoIsHere>["$props"]["heroes"];
  /** A test run: no player can be in it. */
  testRun: boolean;
  /** The campaign's AI is on, so the complication and reinforcement generators are offered. */
  canGenerate: boolean;
  turnTimerSeconds: number | null;
  turnResetKey: string | number;
}>();

const view = defineModel<PlayViewState>("view", { required: true });
const emit = defineEmits<{
  "table-screen": [];
  "reset-view": [];
  tools: [];
  generate: [mode: ComplicationMode];
  abandon: [];
  "end-fight": [];
  "reroll-initiative": [];
}>();

const store = useEncounterRunStore();
const back = useRunnerBack(() => encounterId);

/** Events not yet fired, traps, and events waiting for an answer: what the DM may still need from the Tools sheet. */
const toolsBadge = computed(
  () => store.events.filter((e) => !store.eventsFired.includes(e.id)).length + store.traps.length + store.pendingEvents.length,
);

const moreItems = computed(() =>
  runnerMoreItems({ canGenerate }),
);

function onMore(key: string) {
  if (key === "reroll-initiative") emit("reroll-initiative");
  else if (key === "generate-complication") emit("generate", "complication");
  else if (key === "generate-reinforcements") emit("generate", "reinforcements");
  else if (key === "abandon") emit("abandon");
}
</script>
