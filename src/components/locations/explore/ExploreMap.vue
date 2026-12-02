<template>
  <div class="explore-map-ground relative flex h-full min-h-0 flex-col overflow-hidden">
    <div
      ref="canvasHost"
      data-testid="explore-map-host"
      class="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden active:cursor-grabbing"
      @wheel.prevent="onWheel"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @pointerleave="onPointerLeave"
    >
      <BattleMapStack
        v-if="imageReady"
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
        :door-states="doorStates"
      />

      <ExploreRoomLayer
        v-if="imageReady && cellPx > 0"
        :host-w="hostW"
        :host-h="hostH"
        :cell-px="cellPx"
        :origin-x="gridOrigin.x"
        :origin-y="gridOrigin.y"
        :entering="enteringCells"
        :rooms="view.showZones ? rooms : []"
      />

      <!-- What the party has seen and sees: the DM's translucent hint, never opaque (epic #1133). -->
      <BattleMapFogLayer
        v-if="fogMask && imageReady && cellPx > 0"
        :host-w="hostW"
        :host-h="hostH"
        :cell-px="cellPx"
        :origin-x="gridOrigin.x"
        :origin-y="gridOrigin.y"
        :mask="fogMask"
        :seen="fogSeen"
        :opaque="asPlayer"
        class="pointer-events-none"
      />

      <BattleMapTokenLayer
        v-if="view.showTokens && imageReady && cellPx > 0"
        :host-w="hostW"
        :host-h="hostH"
        :cell-px="cellPx"
        :origin-x="gridOrigin.x"
        :origin-y="gridOrigin.y"
        :combatants="placed"
        :factions="DEFAULT_FACTIONS"
        :selected-instance-ids="selection"
        :on-position-change="moves.commitMove"
        :on-select="moves.onTokenSelect"
        :on-drag-preview="moves.onDragPreview"
      />
      <!-- People at the place, at the AI table: drawn, never selected or moved (no onSelect, nothing draggable). -->
      <BattleMapTokenLayer
        v-if="onlookers.length > 0 && view.showTokens && imageReady && cellPx > 0"
        :host-w="hostW"
        :host-h="hostH"
        :cell-px="cellPx"
        :origin-x="gridOrigin.x"
        :origin-y="gridOrigin.y"
        :combatants="onlookers"
        :factions="DEFAULT_FACTIONS"
        :draggable-instance-ids="NO_TOKENS"
      />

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

      <!-- Pings, measure lines and drawings from the whole table (#1125 decision 12). -->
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

      <div v-if="boxStyle" class="select-box" :style="boxStyle" aria-hidden="true"></div>

      <img v-if="surface.imageUrl && !imageReady" :src="surface.imageUrl" class="hidden-loader" @load="onImageLoad" />
    </div>

    <p
      v-if="!asPlayer"
      data-testid="explore-map-hint"
      class="pointer-events-none absolute bottom-3 left-3 max-w-[40%] rounded-md bg-card/85 px-2 py-1 text-caption text-muted-foreground"
    >
      Click a square and the party moves together, in order. Click one token to send it alone, and again to bring everyone back.
    </p>

    <!-- Fog is the map's memory while exploring, so no Fog, Area or Darkness tools here (#1125 frame 11, epic #1133). -->
    <!-- On a player's own map the belt is only Move and Measure, small and in a corner: in the middle of a map that
         is a strip above the story it lay over what the player was looking at. -->
    <PlayToolbelt
      v-if="imageReady"
      v-model:tool="tool"
      v-model:draw-pinned="drawPinned"
      :tools="asPlayer ? PLAYER_TOOLS : EXPLORE_TOOLS"
      :class="asPlayer ? 'absolute bottom-2 left-2 origin-bottom-left scale-75' : 'absolute bottom-3 left-1/2 -translate-x-1/2'"
      @clear-drawings="table.clearAll()"
    />

    <slot />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { useMapCanvas } from "@/composables/encounters/useMapCanvas";
import BattleMapFogLayer from "@/components/encounters/BattleMapFogLayer.vue";
import BattleMapStack from "@/components/encounters/BattleMapStack.vue";
import BattleMapTokenLayer from "@/components/encounters/BattleMapTokenLayer.vue";
import PlayMovePath from "@/components/encounters/play/PlayMovePath.vue";
import PlayTableMarks from "@/components/encounters/play/PlayTableMarks.vue";
import PlayToolbelt from "@/components/encounters/play/PlayToolbelt.vue";
import { usePlayTableTools } from "@/components/encounters/play/usePlayTableTools";
import { useTableChannel } from "@/composables/table/useTableChannel";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { senderColor } from "@/lib/table/identity";
import { useHotkeys } from "@/composables/useHotkeys";
import { isClick } from "@/components/encounters/play/playPointer";
import { usePlayTokenMoves, type MoveMapState, type MoveTurnBook } from "@/components/encounters/play/usePlayTokenMoves";
import { cellSizeInDisplay, gridLinePositions, gridOriginInDisplay } from "@/lib/battlemap/battleMapGeometry";
import type { FogCellKey } from "@/lib/battlemap/fogMask";
import { doorAt, effectiveDoors } from "@/lib/battlemap/doors";
import { NO_DOOR_STATES, occludersOf } from "@/lib/battlemap/occlusion";
import type { MapLiveDoorState } from "@/types/mapLive.types";
import { readPictureFloor, voidAround } from "@/lib/battlemap/pictureFloor";
import type { BattleSurface } from "@/lib/battlemap/roomBridge";
import type { ExploreFrame } from "@/lib/locations/explore";
import type { ExploreCell } from "@/rules/explore/explorePositions";
import { pathTo, reachable } from "@/rules/fight/terrain/reach";
import type { Cell } from "@/lib/battlemap/movement";
import { DEFAULT_RULESET } from "@/types/ruleset.types";
import { DEFAULT_PLAY_VIEW, PLAY_TOOL_KEYS, type ExploreTool, type PlayTool, type PlayViewState } from "@/components/encounters/play/playTypes";
import { DEFAULT_GRID_OPACITY } from "@/types/location.types";
import { DEFAULT_FACTIONS, type RunCombatant } from "@/types/encounter.types";
import type { CellKey } from "@/types/dungeonMap.types";
import type { Monster } from "@/types/monster.types";
import ExploreRoomLayer from "./ExploreRoomLayer.vue";

/**
 * The site's map while the party explores it (#1125 decision 9, frame 09): the same battle-map stack, token layer and
 * movement rules a fight uses, with the party's tokens, the party's remembered sight as fog for the DM and the room being
 * entered outlined. It writes nothing itself: a move is handed up as the squares the characters now stand on.
 */
const {
  surface,
  tokens,
  rooms,
  enteringCells,
  view = DEFAULT_PLAY_VIEW,
  selectedId = null,
  groupIds = [],
  fogMask = null,
  fogSeen = null,
  doorStates = NO_DOOR_STATES,
  asPlayer = false,
  onlookers = [],
} = defineProps<{
  surface: BattleSurface;
  tokens: RunCombatant[];
  rooms: readonly { id: string; name: string; cells: readonly CellKey[] }[];
  enteringCells: readonly CellKey[];
  view?: PlayViewState;
  /** The token moved on its own, or the lead of the group. */
  selectedId?: string | null;
  /** Several tokens moving together; empty when only `selectedId` is selected. */
  groupIds?: string[];
  /** The squares the party has seen or sees (map memory plus sight); null draws no fog. */
  fogMask?: Set<FogCellKey> | null;
  /** The squares in view right now; a revealed square outside it keeps a partial fog. */
  fogSeen?: ReadonlySet<FogCellKey> | null;
  /** The doors the DM has opened or shut on this map (`map_memory`), over their drawn state. */
  doorStates?: readonly MapLiveDoorState[];
  /**
   * The map as one player sees it at the AI table (#1021): the fog hides what the character has not seen instead
   * of hinting at it, the belt holds only Move and Measure in a corner, and the hint about moving a party is left out.
   */
  asPlayer?: boolean;
  /** People at the place, drawn where they stand and never selected or moved (the AI table's onlookers, 2 Dec 2026). */
  onlookers?: RunCombatant[];
}>();

const emit = defineEmits<{
  /** Characters that now stand on new squares, by party member id. */
  move: [positions: Record<string, ExploreCell>];
  select: [instanceId: string | null];
  "update:groupIds": [instanceIds: string[]];
  /** Characters with no square yet, picked when a square was clicked: seat them there in formation. */
  seat: [memberIds: string[], at: ExploreCell];
  /** The picture's size in image cells, once it has loaded. */
  frame: [frame: ExploreFrame];
  /** A press on a door, under any tool: the door and the state it should take. */
  door: [id: string, open: boolean];
}>();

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

const cellPx = computed(() =>
  cellSizeInDisplay({
    imageNaturalWidth: imageNaturalW.value,
    cellsPerImageWidth: surface.calibration.cells_per_image_width,
    scale: scale.value,
  }),
);
const gridOrigin = computed(() =>
  gridOriginInDisplay({
    panX: panX.value,
    panY: panY.value,
    scale: scale.value,
    imageNaturalWidth: imageNaturalW.value,
    imageNaturalHeight: imageNaturalH.value,
    originXPct: surface.calibration.origin_x_pct,
    originYPct: surface.calibration.origin_y_pct,
  }),
);
const gridVerticals = computed(() => (cellPx.value > 0 ? gridLinePositions(gridOrigin.value.x, hostW.value, cellPx.value) : []));
const gridHorizontals = computed(() => (cellPx.value > 0 ? gridLinePositions(gridOrigin.value.y, hostH.value, cellPx.value) : []));
const gridStrokeOpacity = computed(() => surface.calibration.grid_opacity ?? DEFAULT_GRID_OPACITY);

function imageCellAt(clientX: number, clientY: number): { x: number; y: number } | null {
  const host = canvasHost.value;
  if (!host || cellPx.value <= 0) return null;
  const rect = host.getBoundingClientRect();
  return {
    x: (clientX - rect.left - gridOrigin.value.x) / cellPx.value,
    y: (clientY - rect.top - gridOrigin.value.y) / cellPx.value,
  };
}

// ── Moving: the fight's own rules, with nobody's turn to charge ──────────────

const placed = computed(() => tokens.filter((c) => c.position));
/** No onlooker can be dragged. */
const NO_TOKENS: Set<string> = new Set();
const mapState: MoveMapState = {
  placed,
  monsters: computed<Monster[]>(() => []),
  activeInstanceId: computed<string | null>(() => null),
  // Walls stop a path as they do in a fight; a door stands as the map holds it (drawn, or as the DM left it).
  moveTerrain: computed(() => ({
    difficult: new Set<string>(),
    walls: surface.live ? occludersOf(surface.live, doorStates).segments : [],
  })),
  moveCombatant: (instanceId, position) => {
    const memberId = tokens.find((c) => c.instance_id === instanceId)?.party_member_id;
    if (memberId !== undefined) emit("move", { [memberId]: position });
  },
};
const noTurns: MoveTurnBook = {
  availableMonsters: [],
  availableNpcs: [],
  started: false,
  combatants: [],
  recordMove: () => {},
  undoMove: () => null,
};

const tool = ref<PlayTool>("move");
const EXPLORE_TOOLS: readonly ExploreTool[] = ["move", "measure", "ping", "draw"];
/** One player at the AI table has nobody to ping or draw for. */
const PLAYER_TOOLS: readonly ExploreTool[] = ["move", "measure"];

const auth = useAuthStore();
const campaignStore = useCampaignStore();
const identity = computed(() =>
  auth.user ? { id: auth.user.id, name: auth.publicName ?? "The DM", color: senderColor(auth.user.id) } : null,
);
// The live table (pings, shared measure lines) is the Map Table's. At the AI table one player walks the map alone,
// so their marks stay on their own screen: no channel, local echo only.
const table = useTableChannel(() => (asPlayer ? null : (campaignStore.activeCampaign?.id ?? null)), { identity });
const drawPinned = ref(false);
const tableTools = usePlayTableTools({
  channel: table,
  tool,
  color: () => (identity.value ? identity.value.color : senderColor("")),
  pinned: drawPinned,
});
watch(tool, () => tableTools.cancel());
useHotkeys(() => [
  ...EXPLORE_TOOLS.map((id) => ({ combo: PLAY_TOOL_KEYS[id], description: `${id[0].toUpperCase()}${id.slice(1)} tool`, handler: () => (tool.value = id) })),
  // Lets go of a line or a stroke, and is bound only while one is held, so with nothing held Escape reaches the
  // page's own (back to the whole party) and then the scratchpad's (#1208).
  ...(tableTools.live.value
    ? [{ combo: "escape", description: "Let go of the line", hidden: true, dismiss: true, handler: () => tableTools.cancel() }]
    : []),
]);

// A player's own token walks round walls or not at all, by the search a fight uses (`reachable`), run once per
// place it stands and far enough to cover the map. The Dungeon Master's line stays straight and is never refused.
// A map with no walls drawn has only its picture to go by: the squares it shows no ground on (the dark a building
// is drawn on) are not walked. Read once per picture, for a player's own map only.
const pictureVoid = shallowRef<Set<string> | null>(null);
watch(
  () => [asPlayer, surface.imageUrl, imageReady.value, imageNaturalW.value, imageNaturalH.value] as const,
  async ([player, url, ready, w, h], _old, onCleanup) => {
    let stale = false;
    onCleanup(() => (stale = true));
    pictureVoid.value = null;
    if (!player || !url || !ready || w === 0) return;
    const grid = { cols: Math.ceil(surface.calibration.cells_per_image_width), rows: Math.ceil((surface.calibration.cells_per_image_width * h) / w) };
    const floor = await readPictureFloor(url, grid);
    if (!stale && floor !== null) pictureVoid.value = voidAround(floor, grid);
  },
  { immediate: true },
);

const playerReach = computed(() => {
  const me = asPlayer ? placed.value[0] : undefined;
  if (!me?.position || !imageReady.value || imageNaturalW.value === 0) return null;
  const occluders = surface.live ? occludersOf(surface.live, doorStates) : null;
  const unwalled = occluders === null || (occluders.segments.length === 0 && occluders.solid.size === 0);
  const cols = Math.ceil(surface.calibration.cells_per_image_width);
  const rows = Math.ceil((surface.calibration.cells_per_image_width * imageNaturalH.value) / imageNaturalW.value);
  return reachable({
    mover: { anchor: me.position, footprint: 1, size: "medium" },
    budgetFeet: (cols + rows) * 10,
    terrain: {
      difficult: new Set<string>(),
      blocking: occluders ? occluders.segments : [],
      solid: unwalled && pictureVoid.value ? pictureVoid.value : occluders ? occluders.solid : new Set<string>(),
      bounds: { minX: 0, minY: 0, maxX: cols - 1, maxY: rows - 1 },
    },
    others: [],
    ruleset: DEFAULT_RULESET,
  });
});
function playerRoute(_mover: RunCombatant, to: Cell): readonly Cell[] | null {
  const reach = playerReach.value;
  if (reach === null) return null;
  const path = pathTo(reach, { x: Math.floor(to.x), y: Math.floor(to.y) });
  // The squares between where the token stands and where it is going; the planner adds the last step itself.
  return path === null ? null : path.slice(1, -1);
}

const moves = usePlayTokenMoves({
  ...(asPlayer ? { route: playerRoute } : {}),
  state: mapState,
  store: noTurns,
  selectedId: () => selectedId,
  groupIds: () => groupIds,
  speedOf: () => null,
  canEdit: computed(() => true),
  tool,
  placing: () => false,
  select: (id) => emit("select", id),
  selectGroup: (ids) => emit("update:groupIds", ids),
});
const { selection, preview } = moves;

// The picture's size in squares, for seating a party on a site with no room to stand in.
watch(
  [imageReady, imageNaturalW, imageNaturalH],
  ([ready, w, h]) => {
    if (ready && w > 0 && h > 0) emit("frame", { across: surface.calibration.cells_per_image_width, down: (surface.calibration.cells_per_image_width * h) / w });
  },
  { immediate: true },
);

// A click on a square seats whoever of the selection has no square yet; the placed ones move as usual.
function clickSquare(at: { x: number; y: number } | null) {
  if (at && tool.value === "move") {
    const ids = tokens.flatMap((t) => (!t.position && t.party_member_id !== undefined && selection.value.has(t.instance_id) ? [t.party_member_id] : []));
    if (ids.length > 0) emit("seat", ids, { x: Math.floor(at.x), y: Math.floor(at.y) });
  }
  moves.clickSquare(at);
}

// ── Pointer: pan, click a square, Shift-drag a box ───────────────────────────
const press = ref<{ x: number; y: number; kind: "pan" | "box" } | null>(null);
const boxEnd = ref<{ x: number; y: number } | null>(null);

/** The door under a point and the state a press would give it, or null when none is there. */
function doorPress(at: { x: number; y: number } | null): { id: string; open: boolean } | null {
  if (!at || !surface.live) return null;
  const doors = effectiveDoors(surface.live.doors, doorStates);
  const id = doorAt(doors, at.x, at.y);
  const door = doors.find((d) => d.id === id);
  return door ? { id: door.id, open: !door.open } : null;
}

function onPointerDown(e: PointerEvent) {
  if (!imageReady.value) return;
  moves.hover.value = null;
  // Doors open and shut under any tool, as they do in a fight, so one opened while exploring stays open in the next.
  const door = doorPress(imageCellAt(e.clientX, e.clientY));
  if (door) {
    emit("door", door.id, door.open);
    return;
  }
  if (tableTools.owns.value) {
    const at = imageCellAt(e.clientX, e.clientY);
    if (!at) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    tableTools.down(at, { x: e.clientX, y: e.clientY });
    return;
  }
  if (e.shiftKey) {
    press.value = { x: e.clientX, y: e.clientY, kind: "box" };
    boxEnd.value = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    return;
  }
  press.value = { x: e.clientX, y: e.clientY, kind: "pan" };
  startPan(e);
}

function onPointerMove(e: PointerEvent) {
  if (tableTools.live.value) {
    const at = imageCellAt(e.clientX, e.clientY);
    if (at) tableTools.move(at);
    return;
  }
  if (press.value?.kind === "box") {
    boxEnd.value = { x: e.clientX, y: e.clientY };
    return;
  }
  if (e.buttons === 0) {
    moves.hover.value = imageCellAt(e.clientX, e.clientY);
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
  if (pressed?.kind === "box") {
    if (isClick(pressed, { x: e.clientX, y: e.clientY })) moves.addWaypoint(imageCellAt(e.clientX, e.clientY));
    else moves.selectBox(imageCellAt(pressed.x, pressed.y), imageCellAt(e.clientX, e.clientY));
    return;
  }
  endPan(e);
  // A press on a square that never moved is a move there; a pan that travelled is only a pan.
  if (pressed?.kind === "pan" && isClick(pressed, { x: e.clientX, y: e.clientY })) clickSquare(imageCellAt(e.clientX, e.clientY));
}

function onPointerLeave(e: PointerEvent) {
  tableTools.release();
  moves.hover.value = null;
  press.value = null;
  boxEnd.value = null;
  endPan(e);
}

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

defineExpose({ resetView });
</script>

<style scoped>
.explore-map-ground {
  background: color-mix(in oklab, var(--color-background), black 45%);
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
