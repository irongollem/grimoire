<template>
  <div class="token-layer" :style="{ width: hostW + 'px', height: hostH + 'px' }">
    <div
      v-for="tok in renderedTokens"
      :key="tok.combatant.instance_id"
      class="token"
      :class="{ 'token-dead': tok.dead, 'token-draggable': tok.draggable, 'token-selected': tok.selected }"
      :style="tokenStyle(tok)"
      :ref="(el) => registerTokenEl(tok.combatant.instance_id, el as HTMLElement | null)"
      :aria-label="tok.silhouette ? undefined : tok.combatant.name"
      @pointerdown="tok.draggable ? onTokenPointerDown(tok.combatant.instance_id, $event) : undefined"
    >
      <!-- The name rides the token: a native title tooltip stayed where the token had been after a drag.
           A silhouetted token has none, or hovering it would hand a player the name the canvas hides. -->
      <span v-if="!tok.silhouette" class="token-name">{{ tok.combatant.name }}</span>
      <!-- The DM's map keeps a creature that took the Hide action in place and marks it; the players' map leaves it out. -->
      <span v-if="tok.hiddenMark !== null" class="token-hidden-mark" :title="tok.hiddenMark" :aria-label="tok.hiddenMark" role="img">
        <IconHide class="token-hidden-icon" aria-hidden="true" />
      </span>
      <canvas
        :ref="(el) => registerCanvas(tok.combatant.instance_id, el as HTMLCanvasElement | null)"
        :width="canvasPx(tok.footprint)"
        :height="canvasPx(tok.footprint)"
        class="token-canvas"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, watch } from "vue";
import { travel, travelMs } from "@/lib/motion";
import { IconHide } from "@/lib/icons";
import { HIDDEN, hiddenFromPlayers } from "@/rules/fight/stances";
import { DEFAULT_TOKEN_RING_COLOR, drawToken, type TokenEntity } from "@/lib/tokenRenderer";
import { combatantFootprint } from "@/lib/battlemap/tokenFootprint";
import { cellToPixel, snapPixelToCell } from "@/lib/battlemap/tokenSnap";
import { DEFAULT_FACTIONS, type RunCombatant, type FactionColor } from "@/types/encounter.types";
import { useFormPortraits } from "@/composables/party/useFormPortraits";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import type { Monster } from "@/types/monster.types";
import type { NpcListRow } from "@/types/npc.types";

const {
  hostW,
  hostH,
  cellPx,
  originX,
  originY,
  combatants,
  factions = [],
  monsters = [],
  activeInstanceId = null,
  draggableInstanceIds = null,
  hideHidden = false,
  silhouetteUnseen = false,
  portraitOverrides = null,
  selectedInstanceIds = null,
  walks = null,
  onSlideEnd,
  onPositionChange,
  onSelect,
  onDragPreview,
} = defineProps<{
  hostW: number;
  hostH: number;
  cellPx: number;
  originX: number;
  originY: number;
  combatants: RunCombatant[];
  /** Only each faction's ring colour is read; a player's projection carries no more than that. */
  factions?: readonly FactionColor[];
  monsters?: Monster[];
  npcs?: NpcListRow[];
  activeInstanceId?: string | null;
  /** instance_id -> portrait URL for combatants with a ready vtt-format mini
   *  (frame 13: "A `minis` row with `format:'vtt'` is the portrait"). Takes
   *  priority over the combatant's own `portrait_url` when present. */
  portraitOverrides?: Map<string, string> | null;
  /** If null, all tokens are draggable. Pass an empty Set to make all
   *  read-only, or a specific set to limit drag to one combatant (player
   *  view: their own PC). */
  draggableInstanceIds?: Set<string> | null;
  /** When true, combatants with reveal_state="hidden" are omitted entirely
   *  (player view). DM view leaves this false. */
  hideHidden?: boolean;
  /** When true, combatants with reveal_state="unseen" render the "???"
   *  silhouette (player view). DM view leaves this false. */
  silhouetteUnseen?: boolean;
  /** Tokens drawn with the selection ring (the Play screen's selection, shared with its initiative list). */
  selectedInstanceIds?: ReadonlySet<string> | null;
  /** Cells a token walked, by instance id. A move that ends where its walk ends slides along it; any other slides straight. */
  walks?: ReadonlyMap<string, readonly { x: number; y: number }[]> | null;
  /** A token's slide to its new square settled, or could not play (reduced motion): what comes next may start. */
  onSlideEnd?: (instanceId: string) => void;
  /** A drag ended on this square. False says the token did not move, so a later move of it still slides. */
  onPositionChange?: (instanceId: string, position: { x: number; y: number }) => boolean | void;
  /** A press-and-release on a token that did not move it. `additive` is Shift: add to or drop from the selection. */
  onSelect?: (instanceId: string, additive: boolean) => void;
  /** The square a dragged token would land on, whenever it changes while dragging; null when the drag ends. */
  onDragPreview?: (instanceId: string, position: { x: number; y: number } | null) => void;
}>();

// Token canvases render at a fixed pixel resolution per footprint cell.
// CSS scales them down to the current cellPx. 256 px is high-DPI-friendly
// without thrashing the renderer on every zoom step.
const TOKEN_CANVAS_PX_PER_CELL = 256;
function canvasPx(footprint: number): number {
  return TOKEN_CANVAS_PX_PER_CELL * footprint;
}

/** A press that travels less than this many pixels is a click, not a drag. */
const CLICK_SLOP_PX = 4;

interface DraggingToken {
  instanceId: string;
  pointerId: number;
  shift: boolean;
  /** The last square reported to `onDragPreview`, so a pointer move inside one square reports nothing. */
  previewKey: string;
  startPxX: number;
  startPxY: number;
  startClientX: number;
  startClientY: number;
}
const dragging = ref<DraggingToken | null>(null);
// Only one token drags at a time, so a single-slot override beats a Map
// (no re-allocation on every pointermove).
const dragOverridePx = ref<{ instanceId: string; x: number; y: number } | null>(null);

interface RenderedToken {
  combatant: RunCombatant;
  /** The tooltip of the DM's "hidden" mark ("Hidden (Stealth 17)"), or null when the token is not hiding. */
  hiddenMark: string | null;
  footprint: number;
  pxX: number;
  pxY: number;
  /** The square the token stands on (never pixels, so zooming does not read as a move). */
  cellX: number;
  cellY: number;
  factionColor: string;
  active: boolean;
  dead: boolean;
  draggable: boolean;
  /** Renders the "???" silhouette *and* withholds the name from the token's
   *  own tooltip: a canvas that paints a question mark while the wrapper's
   *  `title` still says "Ash-wight" hands the name to any player who hovers.
   *  Found by the #884 review pass. */
  silhouette: boolean;
  /** Resolved once here — the beast form, the mini override, or the
   *  combatant's own portrait_url — so rendering never has to re-decide the
   *  precedence. */
  imageUrl: string | null;
  selected: boolean;
}

// O(1) lookup maps. Without these, every renderedTokens recompute (60×/s
// during drag) does N × M Array.find calls; with 10 tokens and 50 monsters
// that's 500 finds per frame.
const monstersById = computed(() => {
  const m = new Map<string, Monster>();
  for (const monster of monsters) m.set(monster.id, monster);
  return m;
});
const factionColorById = computed(() => {
  const m = new Map<string, string>();
  const list = factions.length ? factions : DEFAULT_FACTIONS;
  for (const f of list) m.set(f.id, f.color);
  return m;
});

function getFootprint(combatant: RunCombatant): number {
  // The token's size right now (override, beast form, or baked at spawn, so it
  // reaches players who can't read the monsters table). A hand-built combatant
  // that carries none falls back to a fresh lookup of its monster.
  const size = combatant.size ?? (combatant.monster_id ? monstersById.value.get(combatant.monster_id)?.size : undefined);
  return combatantFootprint({ ...combatant, size });
}

function getFactionColor(factionId: string): string {
  return factionColorById.value.get(factionId) ?? DEFAULT_TOKEN_RING_COLOR;
}

/** A token is the creature's face (2 Dec 2026): beast form → mini override →
 *  portrait → nothing, always drawn "cover" and cropped close on the focal
 *  point. The paper doll and the cutout are the inventory's, not the map's. A
 *  wild-shaped druid shows the beast or, for a beast without art, no picture
 *  at all. */
function resolveTokenImage(
  c: RunCombatant,
  /** The beast's picture as it reads now (see `useFormPortraits`); only used while shaped. */
  beastImageUrl: string | null,
  portraitOverride: string | undefined,
): string | null {
  if (c.wildshape) return beastImageUrl;
  if (portraitOverride) return portraitOverride;
  return c.portrait_url ?? null;
}

/** Build renderer input, retaining the portrait focal point only for an image matching its URL. */
function combatantToEntity(
  c: RunCombatant,
  imageUrl: string | null,
  withParty: boolean,
): TokenEntity {
  return {
    id: c.instance_id,
    name: c.name,
    subtitle: "",
    imageUrl,
    imageFit: "cover",
    focalPoint: imageUrl === c.portrait_url ? (c.portrait_focal_point ?? null) : null,
    bgGradient:
      // Someone on the party's side (an ally, a helper) is not a foe, so they do not get the foe's red.
      c.type === "monster" && !withParty
        ? ["#3b0a0a", "#0a0202"]
        : ["#1e3a5f", "#060d1a"],
  };
}

function isDraggable(instanceId: string): boolean {
  if (draggableInstanceIds === null) return true;
  return draggableInstanceIds.has(instanceId);
}

// The factions the played characters stand in: whoever shares one is on their side.
const partyFactions = computed(() => new Set(combatants.filter((c) => c.type === "player").map((c) => c.faction_id)));
const { shownArt } = useHideAiArt();
const formPortraitOf = useFormPortraits(() => combatants.map((c) => c.wildshape));

function hiddenMarkOf(c: RunCombatant): string | null {
  const held = c.conditions.find((cond) => cond.name === HIDDEN);
  if (held === undefined) return null;
  return typeof held.stealth === "number" ? `Hidden (Stealth ${held.stealth})` : "Hidden";
}

const renderedTokens = computed<RenderedToken[]>(() => {
  if (cellPx <= 0) return [];
  let originIndex = 0;
  const override = dragOverridePx.value;
  const result: RenderedToken[] = [];
  for (const c of combatants) {
    if (hideHidden && (c.reveal_state ?? "revealed") === "hidden") continue;
    // A creature that took the Hide action is not on a player's map until it is found (#1021 row 13).
    if (hideHidden && hiddenFromPlayers(c)) continue;
    const footprint = getFootprint(c);
    let cellX: number;
    let cellY: number;
    if (c.position) {
      cellX = c.position.x;
      cellY = c.position.y;
    } else {
      cellX = originIndex;
      cellY = 0;
      // A big creature leaves room for its whole width, so the next unplaced token doesn't sit on it.
      originIndex += Math.ceil(footprint);
    }
    const anchor = cellToPixel({ cellX, cellY, cellPx, originX, originY });
    const dragMatch = override && override.instanceId === c.instance_id ? override : null;
    // Hide AI art (#1178): a hidden portrait draws the token a creature without a picture gets.
    const imageUrl = shownArt(
      resolveTokenImage(
        c,
        c.wildshape ? formPortraitOf(c, c.wildshape).src : null,
        portraitOverrides?.get(c.instance_id),
      ),
    );
    result.push({
      combatant: c,
      hiddenMark: hideHidden ? null : hiddenMarkOf(c),
      footprint,
      cellX,
      cellY,
      pxX: dragMatch?.x ?? anchor.x,
      pxY: dragMatch?.y ?? anchor.y,
      factionColor: getFactionColor(c.faction_id),
      active: c.instance_id === activeInstanceId,
      dead: c.hp <= 0 && c.type === "monster",
      draggable: isDraggable(c.instance_id),
      selected: selectedInstanceIds?.has(c.instance_id) ?? false,
      silhouette: silhouetteUnseen && (c.reveal_state ?? "revealed") === "unseen",
      imageUrl,
    });
  }
  return result;
});

// ── Canvas rendering ──────────────────────────────────────────────────────

const canvasRefs = new Map<string, HTMLCanvasElement>();
const renderControllers = new Map<string, AbortController>();

function registerCanvas(instanceId: string, el: HTMLCanvasElement | null) {
  if (!el) {
    canvasRefs.delete(instanceId);
    return;
  }
  canvasRefs.set(instanceId, el);
}

/**
 * Resize and redraw a registered token canvas after the DOM update, aborting
 * its previous render. Missing canvases are ignored; drawing errors propagate.
 */
async function renderTokenCanvas(tok: RenderedToken) {
  await nextTick();
  const canvas = canvasRefs.get(tok.combatant.instance_id);
  if (!canvas) return;
  const px = canvasPx(tok.footprint);
  if (canvas.width !== px) canvas.width = px;
  if (canvas.height !== px) canvas.height = px;

  renderControllers.get(tok.combatant.instance_id)?.abort();
  const controller = new AbortController();
  renderControllers.set(tok.combatant.instance_id, controller);

  await drawToken(canvas, combatantToEntity(tok.combatant, tok.imageUrl, partyFactions.value.has(tok.combatant.faction_id)), {
    ringColor: tok.factionColor,
    activeTurn: tok.active,
    revealState: tok.silhouette ? "unseen" : "revealed",
    signal: controller.signal,
  });
}

// Position changes via CSS, not the canvas, so dragging a token shouldn't
// redraw any token's canvas. Only redraw when a render-relevant input changes
// (faction colour, active glow, silhouette state, portrait, footprint, name).
const lastRenderKey = new Map<string, string>();
/** Key the canvas appearance, including the doll crop, independently of token position. */
function renderKey(tok: RenderedToken): string {
  return [
    tok.factionColor,
    tok.active ? "1" : "0",
    tok.silhouette ? "1" : "0",
    tok.imageUrl ?? "",
    tok.footprint,
    tok.combatant.name,
  ].join("|");
}

watch(
  renderedTokens,
  (tokens) => {
    const liveIds = new Set<string>();
    for (const tok of tokens) {
      const id = tok.combatant.instance_id;
      liveIds.add(id);
      const key = renderKey(tok);
      if (lastRenderKey.get(id) === key) continue;
      lastRenderKey.set(id, key);
      void renderTokenCanvas(tok);
    }
    // Drop cache entries for tokens that no longer exist (mid-combat despawn).
    for (const id of lastRenderKey.keys()) {
      if (!liveIds.has(id)) lastRenderKey.delete(id);
    }
  },
  { deep: true, immediate: true },
);

// ── Sliding to a new square ───────────────────────────────────────────────
// Presentation only: the token is already at its new left/top, and `travel` plays it in from where it was.

const tokenEls = new Map<string, HTMLElement>();
function registerTokenEl(instanceId: string, el: HTMLElement | null) {
  if (el) tokenEls.set(instanceId, el);
  else tokenEls.delete(instanceId);
}

/** A dropped token is already where the DM put it; its own drag was the move, so it must not slide on arrival. */
const DROP_GRACE_MS = 2000;
const droppedAt = new Map<string, number>();
const lastCells = new Map<string, { x: number; y: number }>();

function slideTo(tok: RenderedToken, from: { x: number; y: number }) {
  const id = tok.combatant.instance_id;
  const el = tokenEls.get(id);
  if (!el) return;
  const rest = { x: tok.cellX, y: tok.cellY };
  const walk = walks?.get(id);
  const walked = walk !== undefined && walk.length > 0 && walk[walk.length - 1].x === rest.x && walk[walk.length - 1].y === rest.y;
  const cells = walked ? walk : [from];
  const points = cells.map((c) => ({ x: (c.x - rest.x) * cellPx, y: (c.y - rest.y) * cellPx }));
  let length = 0;
  let prev = points[0];
  for (const p of [...points.slice(1), { x: 0, y: 0 }]) {
    length += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  void travel(el, points, travelMs(length)).then(() => onSlideEnd?.(id));
}

watch(
  renderedTokens,
  (tokens) => {
    const live = new Set<string>();
    for (const tok of tokens) {
      const id = tok.combatant.instance_id;
      live.add(id);
      const before = lastCells.get(id);
      lastCells.set(id, { x: tok.cellX, y: tok.cellY });
      if (before === undefined || (before.x === tok.cellX && before.y === tok.cellY)) continue;
      const dropped = droppedAt.get(id);
      droppedAt.delete(id);
      if (dragging.value?.instanceId === id) continue;
      if (dropped !== undefined && Date.now() - dropped < DROP_GRACE_MS) continue;
      slideTo(tok, before);
    }
    for (const id of lastCells.keys()) if (!live.has(id)) lastCells.delete(id);
  },
  { flush: "post", immediate: true },
);
onScopeDispose(() => {
  tokenEls.clear();
  droppedAt.clear();
});

// ── Drag handling ─────────────────────────────────────────────────────────

function onTokenPointerDown(instanceId: string, e: PointerEvent) {
  e.stopPropagation();
  e.preventDefault();
  const tok = renderedTokens.value.find((t) => t.combatant.instance_id === instanceId);
  if (!tok) return;
  // Picking a token up selects it, unless it is already part of the selection (a group is dragged as one) or Shift
  // is held (that edits the selection on release, once it is known not to be a drag).
  if (!e.shiftKey && !tok.selected) onSelect?.(instanceId, false);
  dragging.value = {
    instanceId,
    pointerId: e.pointerId,
    shift: e.shiftKey,
    previewKey: "",
    startPxX: tok.pxX,
    startPxY: tok.pxY,
    startClientX: e.clientX,
    startClientY: e.clientY,
  };
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  window.addEventListener("pointermove", onWindowPointerMove);
  window.addEventListener("pointerup", onWindowPointerUp);
  window.addEventListener("pointercancel", onWindowPointerUp);
}

function onWindowPointerMove(e: PointerEvent) {
  const drag = dragging.value;
  if (!drag || e.pointerId !== drag.pointerId) return;
  const dx = e.clientX - drag.startClientX;
  const dy = e.clientY - drag.startClientY;
  dragOverridePx.value = {
    instanceId: drag.instanceId,
    x: drag.startPxX + dx,
    y: drag.startPxY + dy,
  };
  if (!onDragPreview || Math.hypot(dx, dy) < CLICK_SLOP_PX) return;
  const tok = renderedTokens.value.find((t) => t.combatant.instance_id === drag.instanceId);
  if (!tok) return;
  const at = snappedCell(tok);
  const key = `${at.x},${at.y}`;
  if (key === drag.previewKey) return;
  drag.previewKey = key;
  onDragPreview(drag.instanceId, at);
}

/** The cell a token's current (dragged) pixel position would snap to. */
function snappedCell(tok: RenderedToken): { x: number; y: number } {
  return snapPixelToCell({
    pixelX: tok.pxX + (tok.footprint * cellPx) / 2,
    pixelY: tok.pxY + (tok.footprint * cellPx) / 2,
    cellPx,
    originX,
    originY,
    footprint: tok.footprint,
  });
}

function onWindowPointerUp(e: PointerEvent) {
  const drag = dragging.value;
  if (!drag || e.pointerId !== drag.pointerId) return;
  const tok = renderedTokens.value.find((t) => t.combatant.instance_id === drag.instanceId);
  if (!tok) {
    cleanupDrag();
    return;
  }
  const travelled = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
  if (travelled < CLICK_SLOP_PX) onSelect?.(drag.instanceId, drag.shift);
  else {
    droppedAt.set(drag.instanceId, Date.now());
    if (onPositionChange?.(drag.instanceId, snappedCell(tok)) === false) droppedAt.delete(drag.instanceId);
  }
  cleanupDrag();
}

function cleanupDrag() {
  if (dragging.value) onDragPreview?.(dragging.value.instanceId, null);
  dragging.value = null;
  dragOverridePx.value = null;
  window.removeEventListener("pointermove", onWindowPointerMove);
  window.removeEventListener("pointerup", onWindowPointerUp);
  window.removeEventListener("pointercancel", onWindowPointerUp);
}

function tokenStyle(tok: RenderedToken): Record<string, string> {
  const sizePx = tok.footprint * cellPx;
  return {
    left: `${tok.pxX}px`,
    top: `${tok.pxY}px`,
    width: `${sizePx}px`,
    height: `${sizePx}px`,
  };
}
</script>

<style scoped>
.token-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.token {
  position: absolute;
  pointer-events: auto;
  cursor: default;
  touch-action: none;
  user-select: none;
  transition: opacity 200ms ease;
}

.token-draggable {
  cursor: grab;
}

.token-selected {
  border-radius: 9999px;
  box-shadow: 0 0 0 0.1875rem var(--color-primary);
}

/* The name rides under the token, so it moves with it; shown on hover and for the selected token. */
.token-name {
  position: absolute;
  top: 100%;
  left: 50%;
  z-index: 1;
  max-width: 10rem;
  transform: translate(-50%, 0.25rem);
  padding: 0.0625rem 0.375rem;
  border-radius: 0.25rem;
  background: color-mix(in oklab, var(--color-card), transparent 8%);
  color: var(--color-foreground);
  font-size: 0.75rem;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0;
  pointer-events: none;
}

.token:hover .token-name,
.token-selected .token-name {
  opacity: 1;
}

/* A small eye-with-a-slash chip on the token's top corner, in the same card colours as the name label. */
.token-hidden-mark {
  position: absolute;
  top: -0.125rem;
  right: -0.125rem;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.125rem;
  height: 1.125rem;
  border-radius: 9999px;
  border: 1px solid var(--color-border);
  background: color-mix(in oklab, var(--color-card), transparent 8%);
  color: var(--color-foreground);
  pointer-events: none;
}

.token-hidden-icon {
  width: 0.75rem;
  height: 0.75rem;
}

.token-draggable:active {
  cursor: grabbing;
}

.token-canvas {
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
}

.token-dead {
  opacity: 0.5;
}
</style>
