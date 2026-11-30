<template>
  <div class="quest-flow-shell">
    <div
      ref="canvasEl"
      class="quest-flow-canvas"
      aria-label="Quest beat graph editor"
      @pointerenter="pointerOnGraph = true"
      @pointerleave="pointerOnGraph = false"
    >
      <QuestFlowSwimlanes :lanes="swimlanes" :viewport="flow.viewport.value" />
      <VueFlow
        :id="graphId"
        v-model:nodes="nodes"
        v-model:edges="flowEdges"
        :min-zoom="QUEST_FLOW_MIN_ZOOM"
        :max-zoom="2.5"
        :nodes-draggable="true"
        :pan-on-scroll="true"
        :zoom-on-scroll="false"
        :pan-on-drag="[0, 1]"
        :nodes-connectable="editable"
        :default-viewport="initialViewport ?? undefined"
        @node-click="onNodeClick"
        @pane-click="emit('command', { type: 'deselect' })"
        @edge-click="emit('command', { type: 'select-edge', edgeId: $event.edge.id })"
        @node-drag-stop="onNodeDragStop"
        @connect-start="onConnectStart"
        @connect="onConnect"
        @connect-end="onConnectEnd"
        @viewport-change-end="onViewportGesture"
      >
        <template #node-questBeat="slotProps">
          <QuestFlowNode
            :title="slotProps.data.title"
            :kind="slotProps.data.kind"
            :visibility="slotProps.data.visibility"
            :secret="slotProps.data.secret"
            :audience="audienceOf(slotProps.data.audience, slotProps.data.audienceMembers)"
            :selected="slotProps.id === selectedBeatId"
            :current="slotProps.id === currentBeatId"
            :presentation="slotProps.data.presentation"
            :gated="slotProps.data.isGated"
            :is-entry="slotProps.data.isEntry"
            :threads="threads"
            :editable="editable"
            @select="emit('command', { type: 'select', beatId: slotProps.id })"
            @open="emit('command', { type: 'open', beatId: slotProps.id })"
            @delete="editable && emit('command', { type: 'delete-beat', beatId: slotProps.id })"
            @create-next="createNext(slotProps.id)"
          />
        </template>
        <template #edge-questRoute="slotProps">
          <QuestFlowEdge v-bind="slotProps" @select="emit('command', { type: 'select-edge', edgeId: $event })" />
        </template>
      </VueFlow>
      <!-- Story flow frame's canvas legend: the same three colours the wires
           and edge pills already draw with, so the key and the graph can
           never disagree. `pointer-events: none` — it must never steal a
           node drag or a canvas pan. -->
      <div class="quest-flow-legend" aria-hidden="true">
        <span class="quest-flow-legend__item">
          <svg width="24" height="6" viewBox="0 0 24 6"><path d="M0 3h24" stroke="var(--primary)" stroke-width="2" /></svg>
          <span class="text-eyebrow text-muted-foreground">choice</span>
        </span>
        <span class="quest-flow-legend__item">
          <svg width="24" height="9" viewBox="0 0 24 9"><path d="M0 2.5h24M0 6.5h24" stroke="var(--color-tone-info)" stroke-width="1.5" /></svg>
          <span class="text-eyebrow text-muted-foreground">parallel</span>
        </span>
        <span class="quest-flow-legend__item">
          <svg width="24" height="6" viewBox="0 0 24 6"><path d="M0 3h24" stroke="var(--muted-foreground)" stroke-width="1.6" stroke-dasharray="5 4" /></svg>
          <span class="text-eyebrow text-muted-foreground">gated / cut off</span>
        </span>
      </div>
    </div>
    <div class="quest-flow-outline"><QuestGraphOutline :beats="beats" :presentations="presentations" :selected-beat-id="selectedBeatId" :entry-beat-id="entryBeatId" :editable="editable" @command="emit('command', $event)" /></div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { isTextEntry } from "@/lib/canvasControls/keyTargets";
import { resolveZoomKey } from "@/lib/canvasControls/zoomKeys";
import { useVueFlow, VueFlow, type ViewportTransform } from "@vue-flow/core";
import "@vue-flow/core/dist/style.css";
import "@vue-flow/core/dist/theme-default.css";
import QuestFlowNode from "./QuestFlowNode.vue";
import QuestFlowEdge from "./QuestFlowEdge.vue";
import QuestFlowSwimlanes from "./QuestFlowSwimlanes.vue";
import QuestGraphOutline from "./QuestGraphOutline.vue";
import { moveBeatCommand, toQuestFlowGraph, type QuestGraphCommand } from "@/lib/quests/flow";
import { prefersReducedMotion } from "@/lib/motion";
import { openingBeatId, QUEST_FLOW_MIN_ZOOM, QUEST_FLOW_READABLE_ZOOM, viewportShowsAnyNode } from "@/lib/quests/viewport";
import type { QuestBeatPresentation } from "@/lib/quests/presentation";
import { deriveSwimlanes, type SwimlaneRuntimeCursor, type SwimlaneTransition } from "@/lib/quests/swimlanes";
import type { ThreadLike } from "@/lib/quests/threads";
import type { AudienceMember } from "@/lib/reveal";
import { audienceNames } from "@/lib/quests/visibility";
import type { Audience } from "@/types/audience.types";
import type { QuestBeat, QuestBeatEdge, QuestRouteGate } from "@/types/quest.types";

// A beat card is 15rem (240px) wide; it has no fixed height (its content
// grows the grid), so this is a deliberate approximation covering a beat with
// a party chip, an eyebrow, a title and one row of facts — the swimlane only
// needs to fully enclose the node, not hug it exactly.
const SWIMLANE_NODE_SIZE = { width: 240, height: 150 };

const { graphId, beats, edges, presentations = {}, visitedEdgeIds = new Set<string>(), edgeGates = {}, threads = [], runtime = [], transitions = [], selectedBeatId = null, selectedEdgeId = null, currentBeatId = null, entryBeatId = null, frameOnOpen = true, initialViewport = null, editable = true, party = [] } = defineProps<{ graphId: string; beats: QuestBeat[]; edges: QuestBeatEdge[]; presentations?: Record<string, QuestBeatPresentation>; visitedEdgeIds?: ReadonlySet<string>; edgeGates?: Record<string, QuestRouteGate>; threads?: ThreadLike[]; runtime?: SwimlaneRuntimeCursor[]; transitions?: SwimlaneTransition[]; selectedBeatId?: string | null; selectedEdgeId?: string | null; currentBeatId?: string | null; entryBeatId?: string | null; frameOnOpen?: boolean; initialViewport?: ViewportTransform | null; editable?: boolean; party?: AudienceMember[] }>();

/** The chip a members-only beat carries on its node ("2 of 4"); the whole party has none. */
function audienceOf(audience: Audience, members: string[]): { label: string; names: string } | null {
  // No chip for the whole party, and none until the party has loaded (a count of 0 would read wrong).
  if (audience === "party" || party.length === 0) return null;
  if (audience === "nobody") return { label: "No one", names: "" };
  return { label: `${members.length} of ${party.length}`, names: audienceNames(members, party) };
}
const emit = defineEmits<{ command: [command: QuestGraphCommand]; "viewport-change": [viewport: ViewportTransform] }>();
const flow = useVueFlow(graphId);
const canvasEl = ref<HTMLElement | null>(null);
const graph = computed(() => toQuestFlowGraph(beats, edges, presentations, visitedEdgeIds, edgeGates, entryBeatId));
const nodes = computed({ get: () => graph.value.nodes, set: () => undefined });
// The selected route reads as selected on the flow, as a selected beat does.
const flowEdges = computed({
  get: () => graph.value.edges.map((edge) => (edge.id === selectedEdgeId
    ? { ...edge, class: `${edge.class ?? ""} is-selected`.trim(), data: { ...edge.data, selected: true } }
    : edge)),
  set: () => undefined,
});
const swimlanes = computed(() => deriveSwimlanes({ threads, runtime, transitions, beats, nodeSize: SWIMLANE_NODE_SIZE }));
let pendingConnectionSource: string | null = null;
let connectionCompleted = false;

function onNodeClick(event: { node: { id: string } }) { emit("command", { type: "select", beatId: event.node.id }); }
function createNext(beatId: string) {
  const beat = beats.find((candidate) => candidate.id === beatId);
  emit("command", { type: "create", sourceBeatId: beatId, x: (beat?.canvas_x ?? 0) + 320, y: beat?.canvas_y ?? 0 });
}
// A drag moves every selected node, so each one is reported, not just the grabbed one.
function onNodeDragStop(event: { nodes: { id: string; position: { x: number; y: number } }[] }) {
  for (const node of event.nodes) emit("command", moveBeatCommand(node));
}
function onConnect(connection: { source: string | null; target: string | null }) {
  connectionCompleted = true;
  if (editable && connection.source && connection.target && connection.source !== connection.target) emit("command", { type: "link", sourceBeatId: connection.source, targetBeatId: connection.target });
}
function onConnectStart(event: { nodeId?: string | null }) { pendingConnectionSource = event.nodeId ?? null; connectionCompleted = false; }
function onConnectEnd(event?: MouseEvent | TouchEvent) {
  if (!editable || connectionCompleted || !pendingConnectionSource || !event) { pendingConnectionSource = null; return; }
  const point = "changedTouches" in event ? event.changedTouches[0] : event;
  if (point) {
    const position = flow.project({ x: point.clientX, y: point.clientY });
    emit("command", { type: "create", sourceBeatId: pendingConnectionSource, x: position.x, y: position.y });
  }
  pendingConnectionSource = null;
}

/**
 * Persist wherever the canvas now sits.
 *
 * VueFlow only emits `viewportChangeEnd` for changes carrying a d3 `sourceEvent`
 * — that is, gestures. `fitView` and `setCenter` are programmatic and carry
 * none, so its handler returns early and a fitted or recentred view never
 * reached the store. Pressing Fit, leaving for the overview and coming back
 * therefore restored the last view you had *dragged* to, discarding the fit.
 */
function publishViewport() {
  const viewport = flow.viewport.value;
  // A torn-down or unmeasured canvas reports a degenerate transform, and storing
  // that is what puts every beat off-screen on the next open.
  if (!Number.isFinite(viewport.zoom) || viewport.zoom <= 0) return;
  emit("viewport-change", { x: viewport.x, y: viewport.y, zoom: viewport.zoom });
}

/**
 * VueFlow resolves the promise from a viewport move in the d3 transition's
 * "end" callback, and with a duration of zero it never creates that transition
 * — so awaiting one under prefers-reduced-motion would wait forever.
 */
async function settleViewport(move: Promise<boolean>, duration: number) {
  if (duration) await move;
  publishViewport();
  return move;
}

function transitionMs() {
  return prefersReducedMotion() ? 0 : 200;
}

async function fitGraph() {
  awaitingCurrent = false;
  await nextTick();
  const duration = transitionMs();
  return settleViewport(flow.fitView({ padding: 0.2, duration }), duration);
}

/**
 * The first view of a canvas with no usable stored viewport (#944).
 *
 * Fitted, when the fit leaves the beats readable. A long quest fits only as an
 * illegible strip, so it opens on one beat at full size instead (the party's,
 * else the entry, else the leftmost) and Fit stays one press away as the
 * overview. Both moves are instant: there is nothing on screen yet to animate.
 */
async function openView() {
  await nextTick();
  void flow.fitView({ padding: 0.2, duration: 0 });
  awaitingCurrent = false;
  if (flow.viewport.value.zoom < QUEST_FLOW_READABLE_ZOOM) {
    const id = openingBeatId(nodes.value, currentBeatId, entryBeatId);
    const node = nodes.value.find((candidate) => candidate.id === id);
    if (node) void flow.setCenter(node.position.x + 120, node.position.y + 60, { zoom: 1, duration: 0 });
    awaitingCurrent = currentBeatId === null;
  }
  publishViewport();
}

// The party's beat comes from the runtime query, which often answers after the
// nodes have measured, so a long quest first opens on its entry. Move to the
// party's beat when it arrives, unless the DM has already moved the canvas.
let awaitingCurrent = false;
watch(() => currentBeatId, (current) => {
  if (!awaitingCurrent || !current) return;
  awaitingCurrent = false;
  const node = nodes.value.find((candidate) => candidate.id === current);
  if (node) void settleViewport(flow.setCenter(node.position.x + 120, node.position.y + 60, { zoom: 1, duration: 0 }), 0);
});

function onViewportGesture(viewport: ViewportTransform) {
  awaitingCurrent = false;
  emit("viewport-change", viewport);
}

// Zoom shortcuts only. Space-to-pan is VueFlow's own (its pan-activation key), so useCanvasHand, which would also
// claim Space, is not used here; a plain keydown listener cannot fight it. Plain wheel pans and Ctrl/Cmd+wheel or a
// pinch zooms (pan-on-scroll), left or middle drag on the empty pane pans.
// The graph shares its page with the inspector and the rest of the quest, so the keys act only while the pointer is
// over the graph or focus is inside it; anywhere else Ctrl/Cmd + - 0 stay the browser's own zoom.
const pointerOnGraph = ref(false);
function onZoomKey(event: KeyboardEvent) {
  if (isTextEntry(event.target)) return;
  const focusInside = !!canvasEl.value && canvasEl.value.contains(document.activeElement);
  if (!pointerOnGraph.value && !focusInside) return;
  const to = resolveZoomKey(event);
  if (!to) return;
  event.preventDefault();
  if (to === "fit") {
    void fitGraph();
    return;
  }
  // A key zoom is the DM taking the camera, like a gesture: a late runtime answer must not re-centre over it, and
  // VueFlow reports viewport-change-end only for gestures, so the new viewport is published here.
  awaitingCurrent = false;
  const duration = transitionMs();
  if (to === "in") void settleViewport(flow.zoomIn({ duration }), duration);
  else if (to === "out") void settleViewport(flow.zoomOut({ duration }), duration);
  else void settleViewport(flow.zoomTo(1, { duration }), duration);
}
onMounted(() => window.addEventListener("keydown", onZoomKey));
onBeforeUnmount(() => window.removeEventListener("keydown", onZoomKey));

// VueFlow's own fit-view-on-init could only fit, so it is replaced by this:
// once every node has measured, open the canvas the way `openView` decides.
let opened = false;
flow.onNodesInitialized(() => {
  if (opened || !frameOnOpen) return;
  opened = true;
  void openView();
});

// A viewport stored in one window is restored into whatever window comes next,
// and a canvas that was hidden when the transform was captured stores a
// transform computed against zero. Either way the flow opens on empty space
// with the beats off the left edge, and the only clue is that pressing Fit
// flies them in from nowhere. Check before trusting it, and fit if it is wrong.
onMounted(async () => {
  if (!initialViewport) return;
  await nextTick();
  const box = canvasEl.value?.getBoundingClientRect();
  if (!box) return;
  if (viewportShowsAnyNode(initialViewport, nodes.value, { width: box.width, height: box.height })) return;
  await openView();
});

async function focusCurrent() {
  if (!currentBeatId) return false;
  awaitingCurrent = false;
  await nextTick();
  const node = nodes.value.find((candidate) => candidate.id === currentBeatId);
  if (!node) return false;
  const duration = transitionMs();
  return settleViewport(
    flow.setCenter(node.position.x + 120, node.position.y + 60, { zoom: 1.25, duration }),
    duration,
  );
}

// Belt and braces for the round trip the DM actually notices: whatever moved the
// canvas, leaving the surface records where it ended up.
onBeforeUnmount(publishViewport);

defineExpose({ fitGraph, focusCurrent });
</script>

<style scoped>
.quest-flow-shell { min-width: 0; }
.quest-flow-canvas { position: relative; height: min(70vh, 48rem); min-height: 28rem; border: 1px solid var(--border); border-radius: .75rem; overflow: hidden; background: var(--background); }
.quest-flow-outline { display: none; }
.quest-flow-legend {
  position: absolute;
  left: 1.5rem;
  bottom: 0.875rem;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 0.9375rem;
  padding: 0.5rem 0.6875rem;
  border: 1px solid var(--border);
  border-radius: .75rem;
  background: var(--card);
  pointer-events: none;
}
.quest-flow-legend__item { display: inline-flex; align-items: center; gap: 0.375rem; white-space: nowrap; }
/* Choice is the default wire: a solid primary stroke, thicker once visited. */
:deep(.vue-flow__edge-path) { stroke: var(--primary); stroke-width: .1rem; }
:deep(.vue-flow__edge.is-visited .vue-flow__edge-path) { stroke-width: .16rem; }
/* Parallel draws as a two-rail track — the thick tone-info stroke here, and
   the thin background-coloured groove drawn by `QuestFlowEdge`'s own
   `.quest-flow-edge-rail` path on top of it. */
:deep(.vue-flow__edge.is-parallel .vue-flow__edge-path) { stroke: var(--color-tone-info); stroke-width: .35rem; }
:deep(.vue-flow__edge.is-selected .vue-flow__edge-path) { stroke: var(--primary); stroke-width: .3rem; }
:deep(.vue-flow__edge .quest-flow-edge-rail) { fill: none; stroke: var(--background); stroke-width: .1rem; pointer-events: none; }
/* Gated-closed and stranded both read as "not open right now," regardless of
   route kind — placed last so it wins over the parallel rule above when an
   edge is both. */
:deep(.vue-flow__edge.is-closed .vue-flow__edge-path),
:deep(.vue-flow__edge.is-stranded .vue-flow__edge-path) { stroke: var(--muted-foreground); stroke-width: .1rem; stroke-dasharray: 4 3; }
:deep(.vue-flow__edge-text) { fill: var(--foreground); }
:deep(.vue-flow__edge-textbg) { fill: var(--card); }
:deep(.vue-flow__handle) { background: var(--primary); border-color: var(--card); width: .65rem; height: .65rem; }
@media (max-width: 47.99rem) { .quest-flow-canvas { display: none; } .quest-flow-outline { display: block; } }
@media (min-width: 64rem) {
  .quest-flow-shell, .quest-flow-canvas { height: 100%; min-height: 0; }
}
@media (prefers-reduced-motion: reduce) { :deep(.vue-flow__transformationpane), :deep(.vue-flow__nodes) { transition: none !important; } }
</style>
