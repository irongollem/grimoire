<template>
  <PlayShell
    left-label="Initiative"
    right-label="Detail"
    :show-left="hasMap && !phone"
    :card-open="cardOpen"
    :card-mode="mode"
  >
    <template #bar>
      <PlayBar
        v-model:view="view"
        :encounter-id="encounterId"
        :heroes="heroes"
        :test-run="testRun"
        :can-generate="canGenerate"
        :turn-timer-seconds="turnTimerSeconds"
        :turn-reset-key="turnResetKey"
        :has-map="hasMap"
        :tools-open="toolsOpen"
        @table-screen="emit('table-screen')"
        @reset-view="map?.resetView()"
        @tools="toolsOpen = !toolsOpen"
        @generate="emit('generate', $event)"
        @abandon="emit('abandon')"
        @end-fight="emit('end-fight')"
        @reroll-initiative="emit('reroll-initiative')"
      />

      <!-- Lair, legendary and surprise mechanics: a strip, and only when the fight has any. -->
      <div class="px-3 py-1.5 empty:hidden"><RunnerBossMechanics /></div>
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
          <div class="min-h-0 flex-1 overflow-y-auto">
            <PlayRoster :combatants="store.sortedCombatants" :factions="store.factions" :selected-id="rosterPick" :active-id="activeId" @select="onSelect" />
          </div>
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

    <!-- The centre: the map, or the roster (a fight with no map; a phone's List). One pane below md. -->
    <template #map>
      <div class="flex h-full min-h-0 flex-col">
        <p
          v-if="!hasMap"
          class="shrink-0 border-b border-border px-4 py-1.5 text-caption text-muted-foreground"
          data-testid="play-no-map"
        >
          No battle map for this fight · <AppButton variant="link" size="xs" label="Choose a map" @click="chooseMapOpen = true" />
        </p>
        <!-- A touch screen has no tooltip, so why a map cannot open is a line of its own. -->
        <p
          v-if="!hasMap && battleMapReason"
          class="shrink-0 border-b border-border px-4 pb-1.5 text-caption text-muted-foreground/80"
          data-testid="play-no-map-reason"
        >{{ battleMapReason }}</p>

        <div v-if="phone && hasMap" class="shrink-0 border-b border-border bg-card px-3 py-1.5">
          <SegmentedControl v-model="pane" :options="PANES" variant="outline" size="sm" block />
        </div>

        <!-- One selection: the roster's checkboxes and the map's Shift-pick and box fill the same pick. -->
        <div v-if="ids.length > 1" data-slip class="shrink-0 px-2 pt-2" data-testid="play-group-bar">
          <GroupActionBar
            :targets="targets"
            :busy="busy"
            @damage="damage"
            @heal="heal"
            @condition="condition"
            @clear="clear"
            @stop="clear"
          />
        </div>

        <div v-if="showRoster" class="min-h-0 flex-1 overflow-y-auto" data-testid="play-centre-roster">
          <PlayRoster :combatants="store.sortedCombatants" :factions="store.factions" :selected-id="rosterPick" :active-id="activeId" @select="onSelect" />
        </div>

        <template v-if="showMap">
          <div class="min-h-0 flex-1">
            <PlayMap
              ref="map"
              :encounter-id="encounterId"
              :view="view"
              :placing-id="placingId"
              :selected-id="mapSelectedId"
              :group-ids="ids.length > 1 ? ids : []"
              :party-members="partyMembers"
              @select="onMapSelect"
              @update:group-ids="selectAll"
              @update:view="view = $event"
              @unplaced="unplaced = $event"
              @rooms="rooms = $event"
              @placed="placingId = null"
              @cancel-placing="placingId = null"
            />
          </div>
          <!-- No drag on a phone: tap a portrait, then tap a square. -->
          <div v-if="phone" class="max-h-36 shrink-0 overflow-y-auto bg-card">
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
      </div>
    </template>

    <!-- One card for every creature: the one picked, else whose turn it is (and the turn section when that is them). -->
    <template #right>
      <RunnerEntityDetail
        class="min-h-0 flex-1"
        :selected-id="cardId"
        :selected-trap-id="selectedTrapId"
        :monsters="store.availableMonsters"
        :party-members="partyMembers"
        :status="status"
        :return-to="returnTo"
        :closable="mode !== 'column' || status !== 'follows'"
        :has-map="hasMap"
        @toggle-pin="emit('toggle-pin')"
        @back-to-turn="emit('back-to-turn')"
        @back-to-start="map?.backToStart()"
        @close="onCloseDetail"
      />
    </template>

    <template v-if="phone" #foot>
      <div :style="{ paddingBottom: 'var(--dock-bottom, 0px)' }">
        <PlayTurnBar @prev="store.prevTurn()" @next="store.nextTurn()" @open-active="openActive" />
      </div>
    </template>

    <template #overlay>
      <PlayToolsSheet
        v-model:open="toolsOpen"
        :encounter-id="encounterId"
        :selected-trap-id="selectedTrapId"
        @update:selected-trap-id="onPickTrap"
      />
      <RunnerChooseMapDialog v-model:open="chooseMapOpen" :encounter-id="encounterId" :location-id="locationId" />
    </template>
  </PlayShell>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from "vue";
import { useElementSize } from "@vueuse/core";
import AppButton from "@/components/common/controls/AppButton.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import GroupActionBar from "@/components/party/GroupActionBar.vue";
import { provideRunnerGroupActions } from "@/composables/encounters/useRunnerGroupActions";
import { usePlayListSplit } from "@/composables/encounters/usePlayListSplit";
import { useAbove, useIsMobile } from "@/composables/useBreakpoint";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useSoundboardUiStore } from "@/stores/ui/soundboard";
import type { ComplicationMode } from "@/ai/useComplicationGeneration";
import type { PanelFollowStatus } from "@/lib/encounters/panelFollow";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";
import RunnerBossMechanics from "../RunnerBossMechanics.vue";
import RunnerChooseMapDialog from "../RunnerChooseMapDialog.vue";
import RunnerDueConditions from "../RunnerDueConditions.vue";
import RunnerEntityDetail from "../RunnerEntityDetail.vue";
import RunnerPendingEvents from "../RunnerPendingEvents.vue";
import PlayBar from "./PlayBar.vue";
import PlayRoster from "./PlayRoster.vue";
import PlayShell from "./PlayShell.vue";
import PlayToolsSheet from "./PlayToolsSheet.vue";
import PlayTurnBar from "./PlayTurnBar.vue";
import PlayUnplacedTray from "./PlayUnplacedTray.vue";
import { DEFAULT_PLAY_VIEW, type PlayViewState } from "./playTypes";

// The map and its toolbelt are the heavy part of the screen, and a fight with no map never draws them: they load
// only when there is a map to show.
const PlayMap = defineAsyncComponent(() => import("./PlayMap.vue"));
type PlayMapHandle = { resetView(): void; backToStart(): void; scatterInRoom(roomId: string): void };

/**
 * The run screen of every fight (#1437): a bar, the roster, the map when there is one, and one card for the creature
 * on show. EncounterRunner owns the fight's logic and the pick and hands this the pieces; this owns the layout, which
 * is one screen in three widths. From lg the card is a column beside the map and follows the turn; from md it is a
 * slip from the left, over the roster, that a pick opens, so a portrait tablet keeps the whole map; below md it is a full
 * sheet over a one-pane centre (List or Map), with the turn controls in the foot.
 */
const { pinned, shownId, hasMap } = defineProps<{
  encounterId: string;
  heroes: InstanceType<typeof PlayBar>["$props"]["heroes"];
  testRun: boolean;
  canGenerate: boolean;
  turnTimerSeconds: number | null;
  turnResetKey: string | number;
  partyMembers: PartyMember[];
  /** The DM holds this creature's card open across turns. */
  pinned: boolean;
  /** The fight has a battle map. Without one the roster takes the centre. */
  hasMap: boolean;
  /** Why the fight cannot open a map, when it cannot; the tooltip of the way to choose one. */
  battleMapReason?: string | null;
  /** The fight's place now, for the map picker. */
  locationId?: string | null;
  /** The card's creature: the pick, else whose turn it is. The runner follows the turn; this only draws it. */
  shownId: string | null;
  status: PanelFollowStatus | null;
  /** Whose turn it is, when the card shows someone else. */
  returnTo: string | null;
}>();

/** The DM's own pick (a pin included); null while the card follows the turn. */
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
  "back-to-turn": [];
}>();

const store = useEncounterRunStore();
const { ids, targets, busy, selectAll, clear, damage, heal, condition } = provideRunnerGroupActions();

const view = ref<PlayViewState>({ ...DEFAULT_PLAY_VIEW });
const unplaced = ref<RunCombatant[]>([]);
const rooms = ref<{ id: string; name: string }[]>([]);
const placingId = ref<string | null>(null);
const map = ref<PlayMapHandle | null>(null);
const chooseMapOpen = ref(false);

// ── Width ────────────────────────────────────────────────────────────────────
const phone = useIsMobile();
const wide = useAbove("lg");
const mode = computed<"column" | "slip" | "full">(() => (phone.value ? "full" : wide.value ? "column" : "slip"));

type Pane = "list" | "map";
const PANES: { value: Pane; label: string }[] = [
  { value: "list", label: "List" },
  { value: "map", label: "Map" },
];
const pane = ref<Pane>("list");
const showMap = computed(() => hasMap && (!phone.value || pane.value === "map"));
const showRoster = computed(() => !hasMap || (phone.value && pane.value === "list"));

// The divider sizes the roster only while the tray has someone in it; with nobody unplaced the roster has the column.
const column = ref<HTMLElement | null>(null);
const { height: columnHeight } = useElementSize(column);
const split = usePlayListSplit(() => columnHeight.value);
const hasTray = computed(() => unplaced.value.length > 0);

// ── What is on show ──────────────────────────────────────────────────────────
const activeId = computed(() => store.activeCombatant?.instance_id ?? null);
/** A trap in view replaces the creature. */
const cardId = computed(() => (selectedTrapId.value === null ? shownId : null));
const rosterPick = computed(() => (selectedTrapId.value === null ? selectedId.value : null));

// From lg the card is a column that follows the turn, so it is open whenever something is on show. Narrower, it opens
// only on what the DM asked for (a pick, a pin or a trap), so the map keeps its width.
const cardOpen = computed(() => {
  if (selectedTrapId.value !== null) return true;
  return mode.value === "column" ? shownId !== null : selectedId.value !== null;
});

// The map rings the DM's own pick. A pin on whoever's turn it is is not a pick: the card follows them anyway.
const mapSelectedId = computed(() => {
  if (selectedTrapId.value !== null) return null;
  return pinned && selectedId.value === activeId.value ? null : selectedId.value;
});

function onSelect(id: string) {
  // The picked row again does nothing; only a trap on show gives way to it.
  if (id === selectedId.value && selectedTrapId.value === null) return;
  selectedTrapId.value = null;
  selectedId.value = id;
}

function onMapSelect(id: string | null) {
  // A click on empty floor drops a trap view or a passing pick, never a pin.
  if (id === null && pinned) {
    selectedTrapId.value = null;
    return;
  }
  selectedTrapId.value = null;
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
}

/** The phone's turn bar: open whoever's turn it is. */
function openActive() {
  if (activeId.value === null) return;
  selectedTrapId.value = null;
  selectedId.value = activeId.value;
}

// The sound deck is a closed drawer while a fight runs; its hotkeys work and a tap on its handle opens it.
const soundboard = useSoundboardUiStore();
onMounted(() => {
  soundboard.deckDuringFight = "closed";
});
onBeforeUnmount(() => {
  soundboard.deckDuringFight = null;
});
</script>
