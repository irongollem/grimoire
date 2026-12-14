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
        v-if="!narrow"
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
        Round {{ store.round }}
      </span>
      <AppButton
        v-if="!narrow"
        variant="primary"
        size="md"
        label="Next turn"
        :icon-right="IconChevronRight"
        :loading="store.busy"
        @click="store.nextTurn()"
      />
      <!-- The switch is in More, so the bar says while it is on. -->
      <span
        v-if="autopilot && !narrow"
        class="text-label-lg text-muted-foreground"
        data-testid="play-autopilot-on"
      >Autopilot on</span>
      <TurnTimer v-if="turnTimerSeconds !== null" :seconds="turnTimerSeconds" :reset-key="turnResetKey" />
    </div>

    <ManualHelpLink v-if="!narrow" page="encounter-runner" />

    <div class="ml-auto flex flex-wrap items-center gap-2">
      <LookUpButton v-if="!narrow" testid="play-lookup" />
      <RunnerWhoIsHere :heroes="heroes" :test-run="testRun" />
      <AppButton
        v-if="hasMap && !narrow"
        variant="outline"
        size="sm"
        :icon="IconMonitor"
        label="Table screen"
        tooltip="Open the table screen for this map in a new window (for the TV)"
        @click="emit('table-screen')"
      />
      <PlayViewMenu v-if="hasMap" v-model="view" @reset-view="emit('reset-view')" />
      <RunnerRollVisibilityChip />
      <!-- A toggle: pressing it while the sheet is open closes it (the parent flips on each emit). -->
      <span class="relative inline-flex">
        <AppButton
          variant="outline"
          size="sm"
          :icon="IconTool"
          label="Tools"
          :active="toolsOpen"
          :aria-pressed="toolsOpen"
          @click="emit('tools')"
        />
        <span
          v-if="toolsBadge > 0"
          data-testid="tools-badge"
          class="pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-eyebrow font-bold text-primary-foreground"
        >{{ toolsBadge }}</span>
      </span>
      <OverflowMenu label="More combat actions" text="More" :items="moreItems" @select="onMore" />

      <span v-if="!narrow" class="mx-1 h-6 w-px bg-border" aria-hidden="true"></span>

      <AppButton
        v-if="!narrow"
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
import { runnerMoreItems, toolsBadgeCount } from "@/lib/encounters/runnerMenu";
import { IconChevronLeft, IconChevronRight, IconFlag, IconMonitor, IconTool } from "@/lib/icons";
import LookUpButton from "@/components/lookup/LookUpButton.vue";
import { useRunnerBack } from "@/composables/encounters/useRunnerBack";
import { FIRST_TURN_NOTE } from "@/lib/encounters/runnerBack";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useRunnerAutopilot } from "@/composables/encounters/useRunnerAutopilot";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { ComplicationMode } from "@/ai/useComplicationGeneration";
import TurnTimer from "../TurnTimer.vue";
import RunnerRollVisibilityChip from "../RunnerRollVisibilityChip.vue";
import RunnerWhoIsHere from "../RunnerWhoIsHere.vue";
import PlayViewMenu from "./PlayViewMenu.vue";
import type { PlayViewState } from "./playTypes";

/**
 * The one bar for every fight and width (#1437 run screen): where we are and the turn controls, then the few things a
 * DM reaches for mid-fight and, apart from everything, End fight. The rest is in the View menu, the Tools sheet or
 * More. Below md the turn controls move to `PlayTurnBar` in the foot and End fight and Table screen go into More.
 * Lair, legendary and surprise mechanics are a strip in the bar slot beside `RunnerDueConditions`, mounted by the
 * layout (it can hold a whole row, which a header cannot).
 */
const { encounterId, heroes, testRun, canGenerate, turnTimerSeconds, turnResetKey, hasMap, toolsOpen } = defineProps<{
  encounterId: string;
  /** The heroes in the fight, for "who is here". */
  heroes: InstanceType<typeof RunnerWhoIsHere>["$props"]["heroes"];
  /** A test run: no player can be in it. */
  testRun: boolean;
  /** The campaign's AI is on, so the complication and reinforcement generators are offered. */
  canGenerate: boolean;
  turnTimerSeconds: number | null;
  turnResetKey: string | number;
  /** The fight has a battle map: Table screen and View are the map's, so they are absent without one. */
  hasMap: boolean;
  /** The Tools sheet is open, so the button shows pressed. */
  toolsOpen: boolean;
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

/** Below md the turn controls sit in the foot bar and End fight is in More. */
const narrow = useIsMobile();
const autopilot = useRunnerAutopilot();

const toolsBadge = computed(() => toolsBadgeCount(store));

const moreItems = computed(() =>
  runnerMoreItems({
    canGenerate,
    autopilot: autopilot.value,
    // On the wide bar Table screen has a button of its own.
    tableScreen: hasMap && narrow.value,
    endInMenu: narrow.value,
  }),
);

function onMore(key: string) {
  if (key === "autopilot") autopilot.value = !autopilot.value;
  else if (key === "table-screen") emit("table-screen");
  else if (key === "end-fight") emit("end-fight");
  else if (key === "reroll-initiative") emit("reroll-initiative");
  else if (key === "generate-complication") emit("generate", "complication");
  else if (key === "generate-reinforcements") emit("generate", "reinforcements");
  else if (key === "abandon") emit("abandon");
}
</script>
