<template>
  <div class="relative flex h-full min-h-0 flex-col overflow-hidden play-map-ground">
    <div
      ref="canvasHost"
      data-testid="play-map-host"
      class="relative min-h-0 flex-1 touch-none overflow-hidden"
      :class="hostCursor"
      @wheel.prevent="onWheel"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @pointerleave="onPointerLeave"
      @dragover.prevent="onDragOver"
      @dragleave="placeAtPointer = null"
      @drop.prevent="onDrop"
    >
      <div
        v-if="state.loadingState.value"
        class="absolute inset-0 mx-auto flex max-w-lg items-center justify-center p-8 text-center text-body text-muted-foreground"
      >
        {{ state.loadingState.value }}
      </div>

      <!-- Ground, water, grid, standing, top live layer (#1073), under room focus, tokens and fog. -->
      <BattleMapStack
        v-else-if="location && surface && imageReady"
        :host-w="hostW"
        :host-h="hostH"
        :layers="surface"
        :pan-x="panX"
        :pan-y="panY"
        :image-w="imageNaturalW * scale"
        :image-h="imageNaturalH * scale"
        :show-grid="view.showGrid"
        :grid-verticals="gridVerticals"
        :grid-horizontals="gridHorizontals"
        :grid-stroke-opacity="gridStrokeOpacity"
        :cell-px="cellPx"
        :origin-x="gridOrigin.x"
        :origin-y="gridOrigin.y"
        :zones="state.darknessZones.value"
        :door-states="state.doorStates.value"
        :viewers="view.asPlayer ? state.viewers.value : null"
      />

      <!-- Dims the plan outside the encounter's room and outlines it + its terrain zones (frame 13). The DM's
           alone: "As players see it" shows the fog and the senses, not where the fight was set. -->
      <BattleMapRoomFocusLayer
        v-if="!view.asPlayer && !fogArmed && surface?.focusRoomId && imageReady && cellPx > 0"
        :label="FIGHT_LABEL"
        :host-w="hostW"
        :host-h="hostH"
        :cell-px="cellPx"
        :origin-x="gridOrigin.x"
        :origin-y="gridOrigin.y"
        :focus-cells="surface.focusCells"
        :zones="view.showZones ? state.terrainZones.value : []"
      />

      <!-- Every token drags under every tool; a press anywhere else is the tool's. A follower reads only. -->
      <!-- "As player" is the whole player view: tokens the party cannot see dropped, hidden ones omitted, unseen ones a
           silhouette (found by the #884 review pass), and the fog opaque. Under the tokens, as on the Table screen: a
           character standing in the dark is still drawn, the room around them is not. -->
      <BattleMapFogLayer
        v-if="(view.showFog || view.asPlayer || fogArmed) && location && imageReady && cellPx > 0"
        :host-w="hostW"
        :host-h="hostH"
        :cell-px="cellPx"
        :origin-x="gridOrigin.x"
        :origin-y="gridOrigin.y"
        :mask="view.asPlayer ? shownCells(state.memory.value, state.sight.value) : state.memory.value"
        :seen="view.asPlayer ? state.sight.value : null"
        :opaque="view.asPlayer"
      />

      <BattleMapTokenLayer
        v-if="view.showTokens && location && imageReady && cellPx > 0"
        :host-w="hostW"
        :host-h="hostH"
        :cell-px="cellPx"
        :origin-x="gridOrigin.x"
        :origin-y="gridOrigin.y"
        :combatants="view.asPlayer ? tableTokens(state.placed.value, state.sight.value) : state.placed.value"
        :hide-hidden="view.asPlayer"
        :silhouette-unseen="view.asPlayer"
        :factions="state.factions.value"
        :monsters="state.monsters.value"
        :npcs="store.availableNpcs"
        :active-instance-id="state.activeInstanceId.value"
        :draggable-instance-ids="canEdit ? null : READ_ONLY"
        :portrait-overrides="portraitOverrides"
        :selected-instance-ids="selection"
        :on-position-change="moves.commitMove"
        :on-select="moves.onTokenSelect"
        :on-drag-preview="moves.onDragPreview"
        :walks="walks"
        :on-slide-end="playback.slideEnded"
      />

      <!-- The path a move would take, while a token is dragged or a square is hovered (frames 10 and 11). -->
      <PlayMovePath
        v-if="preview && imageReady && cellPx > 0"
        :host-w="hostW"
        :host-h="hostH"
        :cell-px="cellPx"
        :origin-x="gridOrigin.x"
        :origin-y="gridOrigin.y"
        :lines="preview.lines"
        :label-text="preview.text"
        :label-state="preview.state"
        :label-at="preview.labelAt"
      />

      <!-- The area being placed, over the ground and under the tokens' rings. -->
      <PlayAreaLayer
        v-if="area.shown.value && imageReady && cellPx > 0"
        :host-w="hostW"
        :host-h="hostH"
        :cell-px="cellPx"
        :origin-x="gridOrigin.x"
        :origin-y="gridOrigin.y"
        :template="area.shown.value"
        :cells="area.covered.value"
        :placed="area.placed.value !== null"
        :label="areaReadout"
      />

      <!-- Pings, measure lines and drawings from the whole table, ours included (#1125 decision 12). -->
      <PlayTableMarks
        v-if="imageReady && cellPx > 0"
        :host-w="hostW"
        :host-h="hostH"
        :cell-px="cellPx"
        :origin-x="gridOrigin.x"
        :origin-y="gridOrigin.y"
        :pings="table.pings.value"
        :measures="table.measures.value"
        :drawings="table.drawings.value"
      />

      <!-- Where the armed or dragged portrait would land: its footprint snapped to the grid, as a token drag shows it. -->
      <div v-if="placeGhost" class="place-ghost" :style="placeGhost" data-testid="play-place-ghost" aria-hidden="true"></div>

      <div v-if="boxStyle" class="select-box" :style="boxStyle" data-testid="play-select-box" aria-hidden="true"></div>

      <!-- Where the fog brush paints, and how wide: the cursor is hidden over the map while it shows. -->
      <div
        v-if="brushOutline"
        class="fog-brush"
        :class="{ round: shape === 'round', hiding: brushKind === 'hide' }"
        :style="brushOutline"
        data-testid="play-fog-brush"
        aria-hidden="true"
      ></div>

      <img v-if="surface?.imageUrl && !imageReady" :src="surface.imageUrl" class="hidden-loader" @load="onImageLoad" />
    </div>

    <!-- In the corner, not under the toolbelt: nothing else floats there. Shown from the View menu. -->
    <BattleMapLegend v-if="view.showLegend" :zones="state.terrainZones.value" class="absolute left-3 top-3 max-w-[30rem] overflow-hidden rounded-md" />

    <PlayPlacementPrompt
      v-if="canEdit && imageReady"
      :count="state.unplaced.value.length"
      :foes="state.unplaced.value.filter((c) => c.type !== 'player').length"
      :ask-key="state.fightKey.value"
      @place-all="state.placeAll()"
    />

    <p
      v-if="hint"
      data-testid="play-map-hint"
      class="pointer-events-none absolute bottom-3 left-3 max-w-[40%] rounded-md bg-card/85 px-2 py-1 text-caption text-muted-foreground"
    >
      {{ hint }}
    </p>

    <PlayToolbelt
      v-if="canEdit && imageReady"
      v-model:tool="tool"
      v-model:fog-kind="fogKind"
      v-model:shape="shape"
      v-model:size="size"
      v-model:radius="radius"
      v-model:area-shape="areaShape"
      v-model:area-feet="areaFeet"
      v-model:draw-pinned="drawPinned"
      :as-player="view.asPlayer"
      :area-readout="areaReadout"
      class="absolute bottom-3 left-1/2 -translate-x-1/2"
      @reveal-all="state.revealAll(imageNaturalW, imageNaturalH)"
      @hide-all="state.hideAll()"
      @toggle-as-player="emit('update:view', { ...view, asPlayer: !view.asPlayer })"
      @clear-drawings="table.clearAll()"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useMapCanvas } from "@/composables/encounters/useMapCanvas";
import { useCombatantMinis } from "@/composables/encounters/useCombatantMinis";
import { useHotkeys } from "@/composables/useHotkeys";
import { useInjectedTurnPlayback } from "@/composables/encounters/useTurnPlayback";
import { useTestRun } from "@/composables/encounters/useTestRun";
import { hiddenFromPlayers } from "@/rules/fight/stances";
import { useTableChannel } from "@/composables/table/useTableChannel";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { senderColor } from "@/lib/table/identity";
import type { Point } from "@/lib/table/messages";
import { isMacPlatform } from "@/lib/hotkeys";
import { useEncounterRunStore } from "@/stores/encounterRun";
import BattleMapTokenLayer from "@/components/encounters/BattleMapTokenLayer.vue";
import BattleMapFogLayer from "@/components/encounters/BattleMapFogLayer.vue";
import BattleMapStack from "@/components/encounters/BattleMapStack.vue";
import BattleMapRoomFocusLayer from "@/components/encounters/BattleMapRoomFocusLayer.vue";
import BattleMapLegend from "@/components/encounters/BattleMapLegend.vue";
import { imageGrid } from "@/lib/battlemap/imageGrid";
import { cellSizeInDisplay, gridLinePositions, gridOriginInDisplay } from "@/lib/battlemap/battleMapGeometry";
import { cellBrushCells, roundBrushCells, type FogCellKey } from "@/lib/battlemap/fogMask";
import { shownCells, tableTokens } from "@/lib/battlemap/partySight";
import { DEFAULT_GRID_OPACITY } from "@/types/location.types";
import PlayToolbelt from "./PlayToolbelt.vue";
import PlayMovePath from "./PlayMovePath.vue";
import PlayAreaLayer from "./PlayAreaLayer.vue";
import PlayTableMarks from "./PlayTableMarks.vue";
import PlayPlacementPrompt from "./PlayPlacementPrompt.vue";
import { useAreaTool } from "./useAreaTool";
import { usePlayTableTools } from "./usePlayTableTools";
import { footprintOf } from "./playRoster";
import { usePlayMapState } from "./usePlayMapState";
import { usePlayTokenMoves } from "./usePlayTokenMoves";
import { useCombatantSpeeds } from "@/composables/encounters/useCombatantSpeeds";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { isClick, resolvePointerAction } from "./playPointer";
import { cellOnMap } from "./playRoster";
import { snapAnchor } from "@/lib/battlemap/movement";
import { cellToPixel } from "@/lib/battlemap/tokenSnap";
import {
  DEFAULT_PLAY_VIEW,
  PLAY_DRAG_TYPE,
  PLAY_TOOL_KEYS,
  type AreaShape,
  type BrushShape,
  type BrushSize,
  type DarknessRadius,
  type FogBrushKind,
  type PlayMapMode,
  type PlayTool,
  type PlayViewState,
} from "./playTypes";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";

/**
 * The battle map of the Play screen (#1125 decision 9) and of the Table screen window: the stack,
 * its layers, the pointer router and the toolbelt. What it shows and writes (fog, darkness, doors,
 * tokens) lives in usePlayMapState; this file turns pixels into cells.
 */
const {
  encounterId,
  mode = "dm",
  view = DEFAULT_PLAY_VIEW,
  placingId = null,
  selectedId = null,
  groupIds = [],
  partyMembers = [],
} = defineProps<{
  encounterId: string;
  mode?: PlayMapMode;
  view?: PlayViewState;
  /** A portrait armed in the unplaced tray: the next press on the map seats it. */
  placingId?: string | null;
  /** The token the DM is moving: whose turn it is until they pick another. */
  selectedId?: string | null;
  /** Several tokens selected to move together (Shift); empty when only `selectedId` is. */
  groupIds?: string[];
  /** Read for each character's speed. */
  partyMembers?: readonly PartyMember[];
}>();

const emit = defineEmits<{
  /** The combatants with no square, whenever they change: the tray lists exactly these. */
  unplaced: [combatants: RunCombatant[]];
  /** The rooms the map has cells for, the fight's own first: what the tray offers to scatter foes in. */
  rooms: [rooms: { id: string; name: string }[]];
  placed: [instanceId: string];
  "cancel-placing": [];
  /** The DM picked a token on the map (null: Esc cleared the selection and the sheet follows the turn again). */
  select: [instanceId: string | null];
  "update:groupIds": [instanceIds: string[]];
  /** Fog's "As players see it" flips the View menu's switch. */
  "update:view": [view: PlayViewState];
}>();

const store = useEncounterRunStore();
const canEdit = computed(() => mode === "dm");
const READ_ONLY = new Set<string>();

const {
  canvasHost,
  hostW,
  hostH,
  imageNaturalW,
  imageNaturalH,
  imageReady,
  panX,
  panY,
  scale,
  onImageLoad,
  onWheel,
  startPan,
  continuePan,
  endPan,
  resetView,
} = useMapCanvas();

const state = usePlayMapState(
  computed(() => encounterId),
  () => mode,
  () => (imageNaturalW.value > 0 && imageNaturalH.value > 0 ? { w: imageNaturalW.value, h: imageNaturalH.value } : null),
);
const FIGHT_LABEL = "Fight here";
const { surface, location } = state;

const portraitOverrides = useCombatantMinis(state.combatants);

// ── Geometry ──────────────────────────────────────────────────────────────

const cellPx = computed(() =>
  surface.value
    ? cellSizeInDisplay({
        imageNaturalWidth: imageNaturalW.value,
        cellsPerImageWidth: surface.value.calibration.cells_per_image_width,
        scale: scale.value,
      })
    : 0,
);
const gridOrigin = computed(() =>
  surface.value
    ? gridOriginInDisplay({
        panX: panX.value,
        panY: panY.value,
        scale: scale.value,
        imageNaturalWidth: imageNaturalW.value,
        imageNaturalHeight: imageNaturalH.value,
        originXPct: surface.value.calibration.origin_x_pct,
        originYPct: surface.value.calibration.origin_y_pct,
      })
    : { x: 0, y: 0 },
);
const gridVerticals = computed(() =>
  cellPx.value > 0 ? gridLinePositions(gridOrigin.value.x, hostW.value, cellPx.value) : [],
);
const gridHorizontals = computed(() =>
  cellPx.value > 0 ? gridLinePositions(gridOrigin.value.y, hostH.value, cellPx.value) : [],
);
const gridStrokeOpacity = computed(() => surface.value?.calibration.grid_opacity ?? DEFAULT_GRID_OPACITY);

/** A pointer position in the fractional image cells the fog, tokens, darkness and doors share; null before the map has a size. */
function imageCellAt(clientX: number, clientY: number): { x: number; y: number } | null {
  const host = canvasHost.value;
  if (!host || cellPx.value <= 0) return null;
  const rect = host.getBoundingClientRect();
  return {
    x: (clientX - rect.left - gridOrigin.value.x) / cellPx.value,
    y: (clientY - rect.top - gridOrigin.value.y) / cellPx.value,
  };
}

// ── Tools ─────────────────────────────────────────────────────────────────

const tool = ref<PlayTool>("move");
const fogKind = ref<FogBrushKind>("reveal");
const shape = ref<BrushShape>("round");
/** The Fog tool is in hand: the fog shows whatever the View menu says, and the fight room's dimming steps aside. */
const fogArmed = computed(() => tool.value === "fog" && canEdit.value);
/** Where the pointer is over the map (host px), for the fog brush's outline. */
const pointerAt = ref<{ x: number; y: number } | null>(null);
/** The cursor says what a press will do: grab the map, paint fog (the outline stands in for it), click a room, or aim. */
const hostCursor = computed(() => {
  if (tool.value === "move" || !canEdit.value) return "cursor-grab active:cursor-grabbing";
  if (tool.value === "fog") return fogKind.value === "room" ? "cursor-pointer" : "cursor-none";
  return "cursor-crosshair";
});

/** What a brush stroke does; Room is a click, not a stroke, and never reaches the brush. */
const brushKind = computed(() => (fogKind.value === "hide" ? "hide" : "reveal"));
const size = ref<BrushSize>(3);
const radius = ref<DarknessRadius>(15);

const { data: companions } = useCompanions();
const { walkingFeetOf } = useCombatantSpeeds({ members: () => partyMembers, monsters: () => store.availableMonsters, npcs: () => store.availableNpcs, companions: () => companions.value ?? [] });
const moves = usePlayTokenMoves({
  state,
  store,
  selectedId: () => selectedId,
  groupIds: () => groupIds,
  fallbackId: () => state.activeInstanceId.value,
  speedOf: walkingFeetOf,
  canEdit,
  bounds: () => imageGrid(surface.value?.calibration.cells_per_image_width, { w: imageNaturalW.value, h: imageNaturalH.value }),
  tool,
  placing: () => placingId !== null,
  select: (id) => emit("select", id),
  selectGroup: (ids) => emit("update:groupIds", ids),
});
const { selection, preview } = moves;

// ── The table's marks: pings, measure lines, drawings (#1125 decision 12) ──
// Every window of the fight, the follower's included, hears the channel; only the DM's tools send.
const auth = useAuthStore();
const campaignStore = useCampaignStore();
const identity = computed(() =>
  auth.user ? { id: auth.user.id, name: auth.publicName ?? "The DM", color: senderColor(auth.user.id) } : null,
);
const table = useTableChannel(() => campaignStore.activeCampaign?.id ?? null, { identity });
const drawPinned = ref(false);
const tableTools = usePlayTableTools({
  channel: table,
  tool,
  color: () => identity.value?.color ?? senderColor(""),
  pinned: drawPinned,
});

// ── A server-played turn's walk (#1437 decision 6) ──
// The token layer slides along it; the table hears the route too, except for a creature the players must not learn
// about or across ground they cannot see, and never from a rehearsal. A moment: nothing is stored.
const playback = useInjectedTurnPlayback();
const testRun = useTestRun();
const walks = computed(() => {
  const w = playback.walk.value;
  return new Map<string, readonly { x: number; y: number }[]>(w ? [[w.id, w.path]] : []);
});
watch(
  () => playback.walk.value,
  (w) => {
    if (!w || !canEdit.value || testRun.active()) return;
    const mover = state.placed.value.find((c) => c.instance_id === w.id);
    if (!mover || mover.reveal_state === "hidden" || mover.reveal_state === "unseen" || hiddenFromPlayers(mover)) return;
    // A route through ground the players cannot see would show them where the creature went in the dark: their token
    // jumps instead. Same ground as the players' own map shows (what the map remembers plus what is seen now).
    const shown = shownCells(state.memory.value, state.sight.value);
    if (!w.path.every((cell) => shown.has(`${cell.x},${cell.y}`))) return;
    table.sendWalk(w.id, w.path.map((cell): Point => [cell.x, cell.y]));
  },
);

// A turn change is every screen's cue to wipe what was sketched in it, pinned strokes aside.
watch(
  () => state.activeInstanceId.value,
  () => table.clearUnpinned(),
);

// ── Area of effect ──
const areaShape = ref<AreaShape>("sphere");
const areaFeet = ref(20);
const areaCreatures = computed(() =>
  state.placed.value.flatMap((c) => (c.position ? [{ id: c.instance_id, position: c.position, footprint: footprintOf(c, state.monsters.value) }] : [])),
);
const area = useAreaTool({
  shape: areaShape,
  feet: areaFeet,
  token: () => {
    const one = selectedId ?? state.activeInstanceId.value;
    const c = one ? areaCreatures.value.find((a) => a.id === one) : undefined;
    return c ? { position: c.position, footprint: c.footprint } : null;
  },
  creatures: () => areaCreatures.value,
  // The creatures inside become the selection, so they are ringed and the group bar acts on them.
  pick: (ids) => {
    emit("update:groupIds", ids);
    emit("select", ids.length > 0 ? ids[0] : null);
  },
});
const areaReadout = computed(() => (area.shown.value ? `${area.shown.value.feet} ft · ${area.inside.value.length} inside` : null));


// Setting down another shape, or leaving the tool, leaves no stale template or half-measured line behind.
watch([areaShape, areaFeet, tool], () => area.clear());
watch(tool, () => tableTools.cancel());

// Esc backs out one level at a time: an armed portrait, else the selection.
function onEscape() {
  if (tableTools.live.value || area.shown.value) {
    tableTools.cancel();
    area.clear();
    return;
  }
  if (placingId !== null) {
    emit("cancel-placing");
    return;
  }
  moves.clearSelection();
}

const hasDismissable = computed(
  () => tableTools.live.value || area.shown.value || placingId !== null || selectedId !== null || groupIds.length > 0,
);

const ARROWS = { arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] } as const;

useHotkeys(
  () => [
    { combo: PLAY_TOOL_KEYS.move, description: "Move tool", handler: () => (tool.value = "move") },
    { combo: PLAY_TOOL_KEYS.measure, description: "Measure tool", handler: () => (tool.value = "measure") },
    { combo: PLAY_TOOL_KEYS.area, description: "Area tool", handler: () => (tool.value = "area") },
    { combo: PLAY_TOOL_KEYS.fog, description: "Fog tool", handler: () => (tool.value = "fog") },
    { combo: PLAY_TOOL_KEYS.darkness, description: "Darkness tool", handler: () => (tool.value = "darkness") },
    { combo: PLAY_TOOL_KEYS.ping, description: "Ping tool", handler: () => (tool.value = "ping") },
    { combo: PLAY_TOOL_KEYS.draw, description: "Draw tool", handler: () => (tool.value = "draw") },
    // Bound only while there is something to put away, nearest first inside `onEscape`; with nothing, Escape
    // reaches the scratchpad's (#1208).
    ...(hasDismissable.value
      ? [{ combo: "escape", description: "Clear the selection", hidden: true, dismiss: true, handler: onEscape }]
      : []),
    { combo: "mod+z", description: "Take back the last move", handler: (e) => { e.preventDefault(); moves.undoMove("last"); } },
    ...Object.entries(ARROWS).map(([combo, [dx, dy]]) => ({
      combo,
      description: "Step the selected token one square",
      hidden: true,
      handler: (e: KeyboardEvent) => {
        e.preventDefault();
        moves.stepSelected(dx, dy);
      },
    })),
  ],
  { enabled: () => canEdit.value },
);

/** The fog brush's footprint on screen: a circle under the pointer, or the square of cells it will paint. */
const brushOutline = computed(() => {
  const at = pointerAt.value;
  if (!fogArmed.value || fogKind.value === "room" || !at || cellPx.value <= 0) return null;
  const side = size.value * cellPx.value;
  if (shape.value === "round") {
    return { left: `${at.x - side / 2}px`, top: `${at.y - side / 2}px`, width: `${side}px`, height: `${side}px` };
  }
  // The square brush paints whole cells centred on the cell under the pointer (cellBrushCells).
  const half = Math.floor(size.value / 2);
  const cx = Math.floor((at.x - gridOrigin.value.x) / cellPx.value);
  const cy = Math.floor((at.y - gridOrigin.value.y) / cellPx.value);
  return {
    left: `${gridOrigin.value.x + (cx - half) * cellPx.value}px`,
    top: `${gridOrigin.value.y + (cy - half) * cellPx.value}px`,
    width: `${side}px`,
    height: `${side}px`,
  };
});

function brushedCells(clientX: number, clientY: number): Set<FogCellKey> {
  const host = canvasHost.value;
  if (!host) return new Set();
  const rect = host.getBoundingClientRect();
  const fn = shape.value === "round" ? roundBrushCells : cellBrushCells;
  return fn({
    pixelX: clientX - rect.left,
    pixelY: clientY - rect.top,
    cellPx: cellPx.value,
    originX: gridOrigin.value.x,
    originY: gridOrigin.value.y,
    brushCells: size.value,
  });
}

// ── Pointer router ────────────────────────────────────────────────────────
// A draggable token takes its own press (BattleMapTokenLayer stops it), so this only sees presses on
// the bare map. A stroke that starts here is a brush stroke for as long as the pointer is down.
const brushing = ref(false);
/** Where a pan or a box began: a release that never left it is a click on a square. */
const press = ref<{ x: number; y: number; kind: "pan" | "box" } | null>(null);
const boxEnd = ref<{ x: number; y: number } | null>(null);

function onPointerDown(e: PointerEvent) {
  const at = imageCellAt(e.clientX, e.clientY);
  const action = resolvePointerAction({
    imageReady: imageReady.value,
    canEdit: canEdit.value,
    tool: tool.value,
    onDoor: at !== null && state.doorIdAt(at.x, at.y) !== null,
    placing: placingId !== null,
    shift: e.shiftKey,
  });
  moves.hover.value = null;
  if (action === "none") return;
  if (action === "pan") {
    press.value = { x: e.clientX, y: e.clientY, kind: "pan" };
    startPan(e);
    return;
  }
  if (action === "box-select") {
    press.value = { x: e.clientX, y: e.clientY, kind: "box" };
    boxEnd.value = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    return;
  }
  if (action === "brush") {
    // Room reveals the traced room under the click and is done; Brush and Hide paint for as long as the pointer is down.
    if (fogKind.value === "room") {
      if (at) state.revealRoomAt(at.x, at.y);
      return;
    }
    brushing.value = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    state.paintFog(brushedCells(e.clientX, e.clientY), brushKind.value);
    return;
  }
  if (!at) return;
  if (action === "measure" || action === "ping" || action === "draw") {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    tableTools.down(at, { x: e.clientX, y: e.clientY });
    return;
  }
  if (action === "area") {
    area.click(at);
    return;
  }
  if (action === "toggle-door") state.toggleDoorAt(at.x, at.y);
  else if (action === "darkness") state.toggleDarknessAt(at.x, at.y, radius.value);
  else if (placingId !== null) placeAt(placingId, at);
}

function onPointerMove(e: PointerEvent) {
  const host = canvasHost.value;
  if (fogArmed.value && host) {
    const rect = host.getBoundingClientRect();
    pointerAt.value = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  if (tableTools.live.value) {
    const at = imageCellAt(e.clientX, e.clientY);
    if (at) tableTools.move(at);
    return;
  }
  if (tool.value === "area" && canEdit.value && e.buttons === 0) {
    area.hover(imageCellAt(e.clientX, e.clientY));
    return;
  }
  if (brushing.value) {
    state.paintFog(brushedCells(e.clientX, e.clientY), brushKind.value);
    return;
  }
  if (press.value?.kind === "box") {
    boxEnd.value = { x: e.clientX, y: e.clientY };
    return;
  }
  if (placingId !== null && canEdit.value) placeAtPointer.value = imageCellAt(e.clientX, e.clientY);
  if (e.buttons === 0) {
    moves.hover.value = canEdit.value ? imageCellAt(e.clientX, e.clientY) : null;
    return;
  }
  moves.hover.value = null;
  continuePan(e);
}

function onPointerUp(e: PointerEvent) {
  if (tableTools.live.value) {
    const at = imageCellAt(e.clientX, e.clientY);
    if (at) tableTools.up(at, { x: e.clientX, y: e.clientY });
    else tableTools.cancel();
    return;
  }
  const pressed = press.value;
  press.value = null;
  boxEnd.value = null;
  brushing.value = false;
  if (pressed?.kind === "box") {
    const down = pressed;
    if (isClick(down, { x: e.clientX, y: e.clientY })) moves.addWaypoint(imageCellAt(e.clientX, e.clientY));
    else moves.selectBox(imageCellAt(down.x, down.y), imageCellAt(e.clientX, e.clientY));
    return;
  }
  endPan(e);
  // A press on a square that never moved is a move there (a pan that travelled is only a pan).
  if (pressed?.kind === "pan" && isClick(pressed, { x: e.clientX, y: e.clientY })) moves.clickSquare(imageCellAt(e.clientX, e.clientY));
}

function onPointerLeave(e: PointerEvent) {
  pointerAt.value = null;
  placeAtPointer.value = null;
  tableTools.release();
  area.hover(null);
  moves.hover.value = null;
  press.value = null;
  boxEnd.value = null;
  brushing.value = false;
  endPan(e);
}

// The Shift-drag selection box, in host pixels.
const boxStyle = computed(() => {
  const start = press.value;
  const end = boxEnd.value;
  const host = canvasHost.value;
  if (start?.kind !== "box" || !end || !host || isClick(start, end)) return null;
  const rect = host.getBoundingClientRect();
  return {
    left: `${Math.min(start.x, end.x) - rect.left}px`,
    top: `${Math.min(start.y, end.y) - rect.top}px`,
    width: `${Math.abs(end.x - start.x)}px`,
    height: `${Math.abs(end.y - start.y)}px`,
  };
});

// ── Placing a combatant that has no square ────────────────────────────────

/** Where the pointer is over the map while a portrait is armed or dragged in (image cells): the ghost follows it. */
const placeAtPointer = ref<{ x: number; y: number } | null>(null);
watch(
  () => placingId,
  (id) => {
    if (id === null) placeAtPointer.value = null;
  },
);

/** The square a portrait would take for a pointer at `at`: centred like a token drag, then clear of whoever stands there. */
function placementFor(c: RunCombatant, at: { x: number; y: number }) {
  return moves.landingFor(c, snapAnchor(at, footprintOf(c, state.monsters.value)));
}

function placeAt(instanceId: string, at: { x: number; y: number }) {
  const s = surface.value;
  const c = state.combatants.value.find((x) => x.instance_id === instanceId);
  if (!s || !c || imageNaturalW.value <= 0) return;
  const cellsAcross = s.calibration.cells_per_image_width;
  const covered = imageGrid(cellsAcross, { w: imageNaturalW.value, h: imageNaturalH.value });
  // The pointer must be on the picture; where the token then lands is the nearest free square to it.
  if (!covered || !cellOnMap({ x: Math.floor(at.x), y: Math.floor(at.y) }, cellsAcross, covered.rows)) return;
  state.moveCombatant(instanceId, placementFor(c, at));
  emit("placed", instanceId);
}

function onDragOver(e: DragEvent) {
  if (!canEdit.value) return;
  placeAtPointer.value = imageCellAt(e.clientX, e.clientY);
}

function onDrop(e: DragEvent) {
  placeAtPointer.value = null;
  const id = e.dataTransfer?.getData(PLAY_DRAG_TYPE);
  const at = imageCellAt(e.clientX, e.clientY);
  if (!canEdit.value || !id || !at) return;
  placeAt(id, at);
}

const placeGhost = computed(() => {
  const at = placeAtPointer.value;
  const c = placingId ? state.combatants.value.find((x) => x.instance_id === placingId) : undefined;
  if (!at || !c || cellPx.value <= 0) return null;
  const anchor = placementFor(c, at);
  const px = cellToPixel({ cellX: anchor.x, cellY: anchor.y, cellPx: cellPx.value, originX: gridOrigin.value.x, originY: gridOrigin.value.y });
  const side = footprintOf(c, state.monsters.value) * cellPx.value;
  return { left: `${px.x}px`, top: `${px.y}px`, width: `${side}px`, height: `${side}px` };
});

watch(state.unplaced, (list) => emit("unplaced", list), { immediate: true });
watch(state.rooms, (list) => emit("rooms", list), { immediate: true });

const hint = computed(() => {
  if (!canEdit.value) return "";
  const armed = placingId ? state.combatants.value.find((c) => c.instance_id === placingId) : null;
  if (armed) return `Click a square to place ${armed.name}. Esc to cancel.`;
  if (state.unplaced.value.length > 0) return "Drag a portrait onto the map to place it.";
  const undoKey = isMacPlatform() ? "Cmd Z" : "Ctrl Z";
  if (selectedId === null) return `Click a token to pick it, then a square to move it. Arrow keys step whose turn it is one square. ${undoKey} takes it back until the turn ends.`;
  return `Click a square to move there, or drag. Arrow keys step one square. ${undoKey} takes it back until the turn ends.`;
});

// ── Follow the turn ───────────────────────────────────────────────────────
// Centres the map on whoever's turn it starts. Only when the DM asked for it: a map that jumps
// by itself while a DM is brushing fog is worse than one that does not follow.
watch(
  () => [state.activeInstanceId.value, view.followTurn] as const,
  ([id, follow]) => {
    if (!follow || !id || cellPx.value <= 0) return;
    const at = state.combatants.value.find((c) => c.instance_id === id)?.position;
    if (!at) return;
    panX.value += hostW.value / 2 - (gridOrigin.value.x + (at.x + 0.5) * cellPx.value);
    panY.value += hostH.value / 2 - (gridOrigin.value.y + (at.y + 0.5) * cellPx.value);
  },
);

defineExpose({ resetView, backToStart: () => moves.undoMove("all"), scatterInRoom: (roomId: string) => state.scatterInRoom(roomId) });
</script>

<style scoped>
.play-map-ground {
  background: color-mix(in oklab, var(--color-background), black 45%);
}

.fog-brush {
  position: absolute;
  pointer-events: none;
  border: 1px solid rgb(255 255 255 / 0.85);
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.5);
}
.fog-brush.round {
  border-radius: 9999px;
}
.fog-brush.hiding {
  border-style: dashed;
}
.place-ghost {
  position: absolute;
  pointer-events: none;
  border: 2px dashed var(--color-primary);
  border-radius: 0.25rem;
  background: color-mix(in oklab, var(--color-primary), transparent 80%);
}
.select-box {
  position: absolute;
  pointer-events: none;
  border: 1px dashed var(--color-primary);
  background: color-mix(in oklab, var(--color-primary), transparent 88%);
}

.hidden-loader {
  position: absolute;
  width: 0.0625rem;
  height: 0.0625rem;
  opacity: 0;
  pointer-events: none;
}
</style>
