<template>
  <header :class="onePerRow" class="flex shrink-0 items-center gap-x-3 gap-y-2 border-b border-border bg-card px-4 py-2">
    <!-- One press leaves the fight: where the DM came from, else the site it is fought in, else the list (never the builder). -->
    <AppButton
      variant="ghost"
      size="sm"
      :icon="IconChevronLeft"
      :label="back.label"
      collapse-label-on-mobile
      collapse-below="lg"
      :to="back.to"
      data-testid="play-back"
    />
    <h1 class="min-w-0 max-w-[16rem] truncate text-heading-sm font-bold text-foreground">{{ store.encounterName }}</h1>

    <div class="flex items-center gap-2">
      <AppButton
        v-if="!compact"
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
        @click="store.passTurn()"
      />
      <!-- The switch is in More, so the bar says while it is on. -->
      <span
        v-if="autopilot && !narrow"
        class="text-label-lg text-muted-foreground"
        data-testid="play-autopilot-on"
      >Autopilot on</span>
      <TurnTimer v-if="turnTimerSeconds !== null" :seconds="turnTimerSeconds" :reset-key="turnResetKey" />
    </div>

    <ManualHelpLink v-if="!compact" :page="MANUAL_PAGE" />

    <div :class="onePerRow" class="ml-auto flex items-center gap-2">
      <LookUpButton v-if="!compact" testid="play-lookup" />
      <RunnerWhoIsHere :heroes="heroes" :test-run="testRun" :compact="compact" />
      <AppButton
        v-if="hasMap && !compact"
        variant="outline"
        size="sm"
        :icon="IconMonitor"
        label="Table screen"
        tooltip="Open the table screen for this map in a new window (for the TV)"
        @click="emit('table-screen')"
      />
      <PlayViewMenu v-if="hasMap && !compact" v-model="view" @reset-view="emit('reset-view')" />
      <RunnerRollVisibilityChip />
      <ChatButton />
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

      <span v-if="!compact" class="mx-1 h-6 w-px bg-border" aria-hidden="true"></span>

      <AppButton
        v-if="!compact"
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
import ChatButton from "@/components/layout/ChatButton.vue";
import { computed } from "vue";
import { useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import OverflowMenu from "@/components/common/overlays/OverflowMenu.vue";
import { VIEW_PREFIX, runnerMoreItems, toolsBadgeCount } from "@/lib/encounters/runnerMenu";
import { IconChevronLeft, IconChevronRight, IconFlag, IconMonitor, IconTool } from "@/lib/icons";
import { manualPageRoute } from "@/lib/nav";
import LookUpButton from "@/components/lookup/LookUpButton.vue";
import { useRunnerBack } from "@/composables/encounters/useRunnerBack";
import { FIRST_TURN_NOTE } from "@/lib/encounters/runnerBack";
import { useBelow, useIsMobile } from "@/composables/useBreakpoint";
import { useCanLookUp } from "@/composables/layout/useCanLookUp";
import { useLookupUiStore } from "@/stores/ui/lookup";
import { useRunnerAutopilot } from "@/composables/encounters/useRunnerAutopilot";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { ComplicationMode } from "@/ai/useComplicationGeneration";
import TurnTimer from "../TurnTimer.vue";
import RunnerRollVisibilityChip from "../RunnerRollVisibilityChip.vue";
import RunnerWhoIsHere from "../RunnerWhoIsHere.vue";
import PlayViewMenu from "./PlayViewMenu.vue";
import { PLAY_VIEW_ENTRIES, type PlayViewState } from "./playTypes";

/**
 * The one bar for every fight and width (#1437 run screen): where we are and the turn controls, then the few things a
 * DM reaches for mid-fight and, apart from everything, End fight. The rest is in the View menu, the Tools sheet or
 * More. Below md the turn controls move to `PlayTurnBar` in the foot. Below lg the bar keeps one row (Next turn on a tablet, the rolls chip, Tools, More) and Look up, Table screen, View and End fight go into More.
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

const MANUAL_PAGE = "encounter-runner";
const router = useRouter();
const store = useEncounterRunStore();
const back = useRunnerBack(() => encounterId);

/** Below md the turn controls sit in the foot bar. */
const narrow = useIsMobile();
/** Below lg (a portrait tablet and a phone) the bar keeps one row: Next turn, the rolls chip, Tools and More. */
const compact = useBelow("lg");
// A tablet keeps the bar to one row (names truncate before anything wraps); a phone, which has the foot bar, may wrap.
const onePerRow = computed(() => (compact.value && !narrow.value ? "flex-nowrap gap-x-2 [&_button]:whitespace-nowrap [&_span]:whitespace-nowrap" : "flex-wrap"));
const canLookUp = useCanLookUp();
const lookup = useLookupUiStore();
const autopilot = useRunnerAutopilot();

const toolsBadge = computed(() => toolsBadgeCount(store));

const moreItems = computed(() =>
  runnerMoreItems({
    canGenerate,
    autopilot: autopilot.value,
    // The wide bar has a button of its own for each of these; the compact one has none.
    // A tablet's compact bar has no Previous turn button (the phone's is in the foot bar).
    prevTurn: compact.value && !narrow.value ? { disabled: store.busy || !store.canPrevTurn, reason: store.canPrevTurn ? undefined : FIRST_TURN_NOTE } : undefined,
    tableScreen: hasMap && compact.value,
    endInMenu: compact.value,
    lookUp: compact.value && canLookUp.value,
    help: compact.value,
    view: hasMap && compact.value ? PLAY_VIEW_ENTRIES.map((e) => ({ ...e, checked: view.value[e.key] })) : undefined,
  }),
);

function onMore(key: string) {
  if (key === "prev-turn") store.prevTurn();
  else if (key.startsWith(VIEW_PREFIX)) {
    const toggle = key.slice(VIEW_PREFIX.length) as keyof PlayViewState;
    view.value = { ...view.value, [toggle]: !view.value[toggle] };
  } else if (key === "reset-view") emit("reset-view");
  else if (key === "look-up") lookup.openPanel();
  else if (key === "help") void router.push(manualPageRoute(MANUAL_PAGE));
  else if (key === "autopilot") autopilot.value = !autopilot.value;
  else if (key === "table-screen") emit("table-screen");
  else if (key === "end-fight") emit("end-fight");
  else if (key === "reroll-initiative") emit("reroll-initiative");
  else if (key === "generate-complication") emit("generate", "complication");
  else if (key === "generate-reinforcements") emit("generate", "reinforcements");
  else if (key === "abandon") emit("abandon");
}
</script>
