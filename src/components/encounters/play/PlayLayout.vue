<template>
  <PlayShell left-label="Initiative" right-label="Detail">
    <template #bar>
      <PlayBar
        v-model:view="view"
        :encounter-id="encounterId"
        :is-live="isLive"
        :going-live="goingLive"
        :can-go-live="canGoLive"
        :can-generate="canGenerate"
        :turn-timer-seconds="turnTimerSeconds"
        :turn-reset-key="turnResetKey"
        @start="emit('start', $event)"
        @go-live="emit('go-live')"
        @table-screen="emit('table-screen')"
        @reset-view="map?.resetView()"
        @tools="toolsOpen = true"
        @generate="emit('generate', $event)"
        @abandon="emit('abandon')"
        @end-fight="emit('end-fight')"
        @reroll-initiative="emit('reroll-initiative')"
      />

      <RunnerDueConditions />
      <RunnerPendingEvents />
    </template>

    <!-- Initiative, and whoever the map has no square for. -->
    <template #left>
      <h2 class="px-3 pt-3 text-eyebrow uppercase text-muted-foreground">Initiative</h2>
      <PlayInitiativeList :selected-id="shownId" @select="onSelect" />
      <PlayUnplacedTray
        :combatants="unplaced"
        :factions="store.factions"
        :armed-id="placingId"
        :rooms="rooms"
        @arm="placingId = $event"
        @scatter="map?.scatterInRoom($event)"
      />
    </template>

    <template #map>
      <PlayMap
        ref="map"
        :encounter-id="encounterId"
        :view="view"
        :placing-id="placingId"
        :selected-id="shownId"
        :group-ids="groupIds"
        :party-members="partyMembers"
        @select="onMapSelect"
        @update:group-ids="groupIds = $event"
        @update:view="view = $event"
        @unplaced="unplaced = $event"
        @rooms="rooms = $event"
        @placed="placingId = null"
        @cancel-placing="placingId = null"
      />
    </template>

    <!-- The selected combatant's detail; whose turn it is when nobody was picked. -->
    <template #right>
      <PlayTurnCard
        v-if="showTurnCard"
        :party-members="partyMembers"
        :pinned="pinned"
        @toggle-pin="emit('toggle-pin')"
        @back-to-start="map?.backToStart()"
        @open-sheet="fullSheet = true"
      />
      <template v-else-if="shownId !== null || selectedTrapId !== null">
        <RunnerEntityDetail
          :selected-id="shownId"
          :selected-trap-id="selectedTrapId"
          :monsters="store.availableMonsters"
          :party-members="partyMembers"
          :status="status"
          :return-to="returnTo"
          :closable="status !== 'follows'"
          @toggle-pin="emit('toggle-pin')"
          @back-to-turn="backToTurn"
          @close="onCloseDetail"
        />
      </template>
      <p v-else class="p-4 text-body text-muted-foreground">Pick someone in the initiative column to see their sheet.</p>
    </template>

    <template #overlay>
      <PlayToolsSheet
        v-model:open="toolsOpen"
        :encounter-id="encounterId"
        :selected-trap-id="selectedTrapId"
        @update:selected-trap-id="onPickTrap"
      />
    </template>
  </PlayShell>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { ComplicationMode } from "@/ai/useComplicationGeneration";
import type { StartPlan } from "@/lib/encounters/startFight";
import { statusOf } from "@/lib/encounters/panelFollow";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";
import RunnerDueConditions from "../RunnerDueConditions.vue";
import RunnerPendingEvents from "../RunnerPendingEvents.vue";
import RunnerEntityDetail from "../RunnerEntityDetail.vue";
import PlayBar from "./PlayBar.vue";
import PlayInitiativeList from "./PlayInitiativeList.vue";
import PlayMap from "./PlayMap.vue";
import PlayShell from "./PlayShell.vue";
import PlayToolsSheet from "./PlayToolsSheet.vue";
import PlayTurnCard from "./PlayTurnCard.vue";
import PlayUnplacedTray from "./PlayUnplacedTray.vue";
import { DEFAULT_PLAY_VIEW, type PlayViewState } from "./playTypes";

/**
 * The Play screen from tablet width up (#1125 decision 9, frame 10): initiative on the left, the
 * map in the middle, the selected combatant's sheet on the right, and the DM's tools one button
 * away. EncounterRunner owns the fight's logic and hands this the pieces; this owns the layout.
 */
const { pinned } = defineProps<{
  encounterId: string;
  isLive: boolean;
  goingLive: boolean;
  canGoLive: boolean;
  canGenerate: boolean;
  turnTimerSeconds: number | null;
  turnResetKey: string | number;
  partyMembers: PartyMember[];
  /** The DM holds this creature's sheet open across turns. */
  pinned: boolean;
}>();

const selectedId = defineModel<string | null>("selectedId", { required: true });
const selectedTrapId = defineModel<string | null>("selectedTrapId", { required: true });
const toolsOpen = defineModel<boolean>("toolsOpen", { required: true });

const emit = defineEmits<{
  start: [plan: StartPlan];
  "go-live": [];
  "table-screen": [];
  generate: [mode: ComplicationMode];
  abandon: [];
  "end-fight": [];
  "reroll-initiative": [];
  "toggle-pin": [];
}>();

const store = useEncounterRunStore();
const view = ref<PlayViewState>({ ...DEFAULT_PLAY_VIEW });
const unplaced = ref<RunCombatant[]>([]);
const rooms = ref<{ id: string; name: string }[]>([]);
const placingId = ref<string | null>(null);
const map = ref<InstanceType<typeof PlayMap> | null>(null);

// Nobody picked: the sheet is whose turn it is, and follows the turn. A trap in view replaces it.
const shownId = computed(() => {
  if (selectedTrapId.value !== null) return null;
  return selectedId.value ?? store.activeCombatant?.instance_id ?? null;
});

// Tokens picked together on the map (Shift); the primary one is `selectedId`.
const groupIds = ref<string[]>([]);
// Looking at the turn-taker's full sheet instead of their card.
const fullSheet = ref(false);

// A group and a full sheet last until the turn moves on. The pick and the pin are the runner's (`useRunnerPanelFollow`).
watch(
  () => store.activeCombatant?.instance_id,
  () => {
    groupIds.value = [];
    fullSheet.value = false;
  },
);

// Whose turn it is gets the turn card, whatever the sheet would otherwise show; anyone else gets their sheet.
const showTurnCard = computed(
  () => store.started && !fullSheet.value && selectedTrapId.value === null && shownId.value !== null && shownId.value === store.activeCombatant?.instance_id,
);
const status = computed(() =>
  statusOf({ pickedId: selectedId.value, pinned }, store.started ? (store.activeCombatant?.instance_id ?? null) : null),
);
const returnTo = computed(() => {
  const active = store.activeCombatant;
  if (!store.started || !active || selectedTrapId.value !== null) return null;
  return fullSheet.value || shownId.value !== active.instance_id ? active.name : null;
});

function backToTurn() {
  fullSheet.value = false;
  selectedId.value = null;
  groupIds.value = [];
}

function onSelect(id: string) {
  selectedTrapId.value = null;
  fullSheet.value = false;
  selectedId.value = id;
  groupIds.value = [];
}

function onMapSelect(id: string | null) {
  // A click on empty floor drops a trap view or a passing pick, never a pin.
  if (id === null && pinned) {
    selectedTrapId.value = null;
    return;
  }
  selectedTrapId.value = null;
  fullSheet.value = false;
  selectedId.value = id;
}

function onPickTrap(id: string | null) {
  selectedTrapId.value = id;
  // A pin waits behind the trap and is back when the trap closes.
  if (id && !pinned) selectedId.value = null;
}

function onCloseDetail() {
  // Closing a trap goes back to what was behind it.
  if (selectedTrapId.value !== null) {
    selectedTrapId.value = null;
    return;
  }
  selectedId.value = null;
  fullSheet.value = false;
}
</script>
