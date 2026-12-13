<template>
  <PlayShell left-label="Initiative" right-label="Detail">
    <template #bar>
      <PlayBar
        v-model:view="view"
        :encounter-id="encounterId"
        :heroes="heroes"
        :test-run="testRun"
        :can-generate="canGenerate"
        :turn-timer-seconds="turnTimerSeconds"
        :turn-reset-key="turnResetKey"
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

    <!-- Initiative, and whoever the map has no square for. The divider between them is the DM's to drag. -->
    <template #left>
      <div ref="column" class="flex min-h-0 flex-1 flex-col">
        <div
          class="flex min-h-0 flex-col"
          :class="hasTray ? 'shrink-0' : 'flex-1'"
          :style="hasTray ? { height: `${split.height.value}px` } : undefined"
          data-testid="play-initiative-pane"
        >
          <h2 class="px-3 pt-3 text-eyebrow uppercase text-muted-foreground">Initiative</h2>
          <PlayInitiativeList :selected-id="shownId" @select="onSelect" />
        </div>
        <div
          v-if="hasTray"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the initiative list"
          :aria-valuenow="split.height.value"
          :aria-valuemin="split.min"
          :aria-valuemax="Number.isFinite(split.max.value) ? split.max.value : undefined"
          tabindex="0"
          class="group relative z-10 flex h-3 shrink-0 cursor-row-resize items-center outline-none"
          data-testid="play-list-divider"
          @pointerdown="split.startDrag"
          @dblclick="split.reset()"
          @keydown.up.prevent="split.nudge(-1)"
          @keydown.down.prevent="split.nudge(1)"
        >
          <span
            class="h-0.5 w-full transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary"
            :class="split.dragging.value ? 'bg-primary' : 'bg-border'"
          ></span>
        </div>
        <PlayUnplacedTray
          :combatants="unplaced"
          :factions="store.factions"
          :armed-id="placingId"
          :rooms="rooms"
          @arm="placingId = $event"
          @scatter="map?.scatterInRoom($event)"
        />
      </div>
    </template>

    <template #map>
      <PlayMap
        ref="map"
        :encounter-id="encounterId"
        :view="view"
        :placing-id="placingId"
        :selected-id="mapSelectedId"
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
import { useElementSize } from "@vueuse/core";
import { usePlayListSplit } from "@/composables/encounters/usePlayListSplit";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { ComplicationMode } from "@/ai/useComplicationGeneration";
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
  heroes: InstanceType<typeof PlayBar>["$props"]["heroes"];
  testRun: boolean;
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

// The divider sizes the list only while the tray has someone in it; with nobody unplaced the list has the column.
const column = ref<HTMLElement | null>(null);
const { height: columnHeight } = useElementSize(column);
const split = usePlayListSplit(() => columnHeight.value);
const hasTray = computed(() => unplaced.value.length > 0);

// Nobody picked: the sheet is whose turn it is, and follows the turn. A trap in view replaces it.
const shownId = computed(() => {
  if (selectedTrapId.value !== null) return null;
  return selectedId.value ?? store.activeCombatant?.instance_id ?? null;
});

// The map rings the DM's own pick. A pin on whoever's turn it is is not a pick: the card follows them anyway.
const mapSelectedId = computed(() => {
  if (selectedTrapId.value !== null) return null;
  return pinned && selectedId.value === store.activeCombatant?.instance_id ? null : selectedId.value;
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
  () => !fullSheet.value && selectedTrapId.value === null && shownId.value !== null && shownId.value === store.activeCombatant?.instance_id,
);
const status = computed(() =>
  statusOf({ pickedId: selectedId.value, pinned }, store.activeCombatant?.instance_id ?? null),
);
const returnTo = computed(() => {
  const active = store.activeCombatant;
  if (!active || selectedTrapId.value !== null) return null;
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
