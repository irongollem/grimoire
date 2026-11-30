import type { Edge, Node } from "@vue-flow/core";
import type { Audience } from "@/types/audience.types";
import type { QuestBeat, QuestBeatEdge, QuestRouteGate, QuestRouteKind } from "@/types/quest.types";
import type { QuestBeatPresentation } from "./presentation";

export interface QuestFlowNodeData {
  beatId: string;
  title: string;
  kind: string;
  visibility: string;
  /** A secret beat is never rumored by a move: the node says so beside the dots. */
  secret: boolean;
  /** The party, or only `audienceMembers` see the beat once shown (the node chips a members-only one). */
  audience: Audience;
  audienceMembers: string[];
  presentation?: QuestBeatPresentation;
  /** True when at least one incoming route is currently closed by a gate —
   *  drawn as a dashed muted border, independent of the wire itself (a beat
   *  can be gated from one route and open from another). */
  isGated: boolean;
  /** True for the one beat named by `quests.entry_beat_id` — the story's
   *  formal opening, as opposed to a computed graph root. */
  isEntry: boolean;
}
export type QuestFlowNode = Node<QuestFlowNodeData>;
export interface QuestFlowEdgeData {
  edgeId: string;
  visited: boolean;
  gate: QuestRouteGate | null;
  routeKind: QuestRouteKind;
  threadLabel: string | null;
  /** The route's destination, for the self-labelling pill's fallback text —
   *  a parallel route with no authored `label` still has something to
   *  say ("opens <target title>"), and a choice route always names its target. */
  targetTitle: string;
  /** The target beat's own reach is `stranded` — the run has walked past the
   *  last junction that could still lead here. */
  stranded: boolean;
  /** The route selected in the drawer; set by the canvas, not the graph. */
  selected?: boolean;
}
export type QuestFlowEdge = Edge<QuestFlowEdgeData>;

export type QuestGraphCommand =
  | { type: "select" | "open" | "delete-beat"; beatId: string }
  | { type: "move"; beatId: string; x: number; y: number }
  | { type: "link"; sourceBeatId: string; targetBeatId: string }
  | { type: "create"; sourceBeatId?: string; x?: number; y?: number }
  | { type: "select-edge"; edgeId: string }
  | { type: "deselect" };

export function toQuestFlowGraph(
  beats: QuestBeat[],
  edges: QuestBeatEdge[],
  presentations: Record<string, QuestBeatPresentation> = {},
  visitedEdgeIds: ReadonlySet<string> = new Set(),
  routeGates: Record<string, QuestRouteGate> = {},
  entryBeatId: string | null = null,
) {
  const beatsById = new Map(beats.map((beat) => [beat.id, beat]));
  const gatedClosedTargetIds = new Set(
    edges.filter((edge) => {
      const gate = routeGates[edge.id];
      return gate && !gate.is_open;
    }).map((edge) => edge.target_beat_id),
  );
  const nodes: QuestFlowNode[] = beats.map((beat) => ({
    id: beat.id,
    type: "questBeat",
    position: { x: beat.canvas_x, y: beat.canvas_y },
    data: {
      beatId: beat.id,
      title: beat.title,
      kind: beat.kind,
      visibility: beat.visibility,
      secret: beat.secret,
      audience: beat.audience,
      audienceMembers: beat.audience_members,
      presentation: presentations[beat.id],
      isGated: gatedClosedTargetIds.has(beat.id),
      isEntry: beat.id === entryBeatId,
    },
  }));
  const flowEdges: QuestFlowEdge[] = edges.map((edge) => {
    const gate = routeGates[edge.id] ?? null;
    const stranded = presentations[edge.target_beat_id]?.reach === "stranded";
    return {
      id: edge.id,
      source: edge.source_beat_id,
      target: edge.target_beat_id,
      type: "questRoute",
      class: [
        "quest-flow-route",
        visitedEdgeIds.has(edge.id) && "is-visited",
        gate && !gate.is_open && "is-closed",
        edge.route_kind === "parallel" && "is-parallel",
        stranded && "is-stranded",
      ].filter(Boolean).join(" "),
      data: {
        edgeId: edge.id,
        visited: visitedEdgeIds.has(edge.id),
        gate,
        routeKind: edge.route_kind,
        threadLabel: edge.label,
        targetTitle: beatsById.get(edge.target_beat_id)?.title || "Untitled beat",
        stranded,
      },
    };
  });
  return { nodes, edges: flowEdges };
}

export function moveBeatCommand(
  node: Pick<QuestFlowNode, "id" | "position">,
): QuestGraphCommand {
  return {
    type: "move",
    beatId: node.id,
    x: node.position.x,
    y: node.position.y,
  };
}

export function retainSelectedBeatId(
  selectedBeatId: string | null,
  beats: Pick<QuestBeat, "id">[],
) {
  return selectedBeatId && beats.some((beat) => beat.id === selectedBeatId)
    ? selectedBeatId
    : null;
}

/** Applies persisted coordinates back to domain rows without retaining any
 * Vue Flow object. Used by save round-trip tests and optimistic rollback. */
export function applyFlowPositions(
  beats: QuestBeat[],
  nodes: Array<Pick<QuestFlowNode, "id" | "position">>,
): QuestBeat[] {
  const positions = new Map(nodes.map((node) => [node.id, node.position]));
  return beats.map((beat) => {
    const position = positions.get(beat.id);
    return position
      ? { ...beat, canvas_x: position.x, canvas_y: position.y }
      : beat;
  });
}

/** What a route's pill names: what the party does (the route's own label), else where it leads. */
export function routeLabelText(label: string | null | undefined, targetTitle: string | undefined): string {
  const own = label?.trim();
  return own || targetTitle || "";
}
