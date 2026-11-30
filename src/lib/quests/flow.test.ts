import { describe, expect, it } from "vitest";
import { applyFlowPositions, moveBeatCommand, retainSelectedBeatId, routeLabelText, toQuestFlowGraph } from "./flow";
import type { QuestBeat, QuestBeatEdge, QuestRouteGate } from "@/types/quest.types";
import type { QuestBeatPresentation } from "./presentation";

const beat = (id: string, x: number, y: number): QuestBeat => ({
  id, quest_id: "quest", campaign_id: "campaign", title: id, dm_content: null, secret: false, canon_secret_id: null, audience: "party", audience_members: [],
  read_aloud: null, how_it_plays: null, converge_mode: "any",
  rumor_text: null, reveal_text: null, visibility: "hidden", kind: "neutral",
  presentation_hint: null, canvas_x: x, canvas_y: y, is_improvised: false, staged_at_location_id: null, improv_reviewed_at: null, what_happened: null, ai_provenance: null,
  created_by: "dm", created_at: "now", updated_at: "now",
});

describe("quest flow adapter", () => {
  it("round-trips coordinates and edges without library state leaking into beats", () => {
    const beats = [beat("a", 10, 20), beat("b", 30, 40)];
    const edges = [{ id: "e", quest_id: "quest", campaign_id: "campaign", source_beat_id: "a", target_beat_id: "b", created_by: "dm", created_at: "now" }] as QuestBeatEdge[];
    const graph = toQuestFlowGraph(beats, edges);
    graph.nodes[0]!.position = { x: 125.5, y: -44 };
    expect(applyFlowPositions(beats, graph.nodes)).toEqual([beat("a", 125.5, -44), beat("b", 30, 40)]);
    expect(graph.edges[0]).toMatchObject({ source: "a", target: "b" });
    expect(graph.edges[0]!.data!.gate).toBeNull();
  });

  it("emits a domain move command rather than a Vue Flow node", () => {
    expect(moveBeatCommand({ id: "a", position: { x: 4, y: 8 } })).toEqual({ type: "move", beatId: "a", x: 4, y: 8 });
  });

  it("maps shared presentation and visited-route state without changing domain rows", () => {
    const presentation = { isCurrent: true, isVisited: true, isReady: false, isDisconnected: false, reach: "current", prepGapCount: 1, prepGaps: [{ kind: "guidance", label: "Add DM guidance" }], handoutCount: 1, loot: { total: 1, undispatched: 1, unclaimed: 0 }, currentThreadIds: [], payoffCount: 0, unlocksQuest: false, convergeLabel: null, site: null } satisfies QuestBeatPresentation;
    const edges = [{ id: "e", source_beat_id: "a", target_beat_id: "b" }] as QuestBeatEdge[];
    const graph = toQuestFlowGraph([beat("a", 0, 0), beat("b", 1, 1)], edges, { a: presentation }, new Set(["e"]));
    expect(graph.nodes[0]!.data!.presentation).toBe(presentation);
    expect(graph.edges[0]).toMatchObject({ type: "questRoute", class: "quest-flow-route is-visited", data: { visited: true } });
  });

  it("marks a gated edge's class distinctly when the gate is closed", () => {
    const edges = [{ id: "e", source_beat_id: "a", target_beat_id: "b" }] as QuestBeatEdge[];
    const closedGate = { mode: "all" as const, is_open: false, conditions: [{ objective_id: "o1", objective: "Save the princess", statuses: ["complete" as const], current_status: "pending" as const, met: false }] } satisfies QuestRouteGate;
    const graph = toQuestFlowGraph([beat("a", 0, 0), beat("b", 1, 1)], edges, {}, new Set(), { e: closedGate });
    expect(graph.edges[0]!.class).toBe("quest-flow-route is-closed");
    expect(graph.edges[0]!.data!.gate).toBe(closedGate);
  });

  it("marks only the beat matching entryBeatId as the entry, and none when it is null", () => {
    const beats = [beat("a", 0, 0), beat("b", 1, 1)];
    const withEntry = toQuestFlowGraph(beats, [], {}, new Set(), {}, "b");
    expect(withEntry.nodes[0]!.data!.isEntry).toBe(false);
    expect(withEntry.nodes[1]!.data!.isEntry).toBe(true);
    const withoutEntry = toQuestFlowGraph(beats, []);
    expect(withoutEntry.nodes[0]!.data!.isEntry).toBe(false);
    expect(withoutEntry.nodes[1]!.data!.isEntry).toBe(false);
  });

  it("calls a route's untitled target 'Untitled beat', and flags no beat as gated by an open gate", () => {
    const edges = [{ id: "e", source_beat_id: "a", target_beat_id: "b", route_kind: "choice", label: null, note: null }] as QuestBeatEdge[];
    const openGate = { mode: "all" as const, is_open: true, conditions: [] } satisfies QuestRouteGate;
    const graph = toQuestFlowGraph([beat("a", 0, 0), { ...beat("b", 1, 1), title: "" }], edges, {}, new Set(), { e: openGate });
    expect(graph.edges[0]!.data!.targetTitle).toBe("Untitled beat");
    expect(graph.nodes[1]!.data!.isGated).toBe(false);
  });

  it("retains selection across refreshed row objects and clears deleted beats", () => {
    expect(retainSelectedBeatId("a", [beat("a", 50, 60)])).toBe("a");
    expect(retainSelectedBeatId("a", [beat("b", 50, 60)])).toBeNull();
  });

  it("draws route kind and the opened thread's label into the edge, and the target's own title as the fallback", () => {
    const edges = [
      { id: "choice", source_beat_id: "a", target_beat_id: "b", route_kind: "choice", label: null, note: null },
      { id: "parallel", source_beat_id: "a", target_beat_id: "b", route_kind: "parallel", label: "The Drowned Vault", note: null },
    ] as QuestBeatEdge[];
    const graph = toQuestFlowGraph([beat("a", 0, 0), beat("b", 1, 1)], edges);
    expect(graph.edges[0]!.class).toBe("quest-flow-route");
    expect(graph.edges[0]!.data).toMatchObject({ routeKind: "choice", threadLabel: null, targetTitle: "b" });
    expect(graph.edges[1]!.class).toBe("quest-flow-route is-parallel");
    expect(graph.edges[1]!.data).toMatchObject({ routeKind: "parallel", threadLabel: "The Drowned Vault", targetTitle: "b" });
  });

  it("flags an edge into a beat the run has cut off, and flags that beat as gated when a route in is closed", () => {
    const presentation = { isCurrent: false, isVisited: false, isReady: true, isDisconnected: false, reach: "stranded", prepGapCount: 0, prepGaps: [], handoutCount: 0, loot: { total: 0, undispatched: 0, unclaimed: 0 }, currentThreadIds: [], payoffCount: 0, unlocksQuest: false, convergeLabel: null, site: null } satisfies QuestBeatPresentation;
    const edges = [{ id: "e", source_beat_id: "a", target_beat_id: "b", route_kind: "choice", label: null, note: null }] as QuestBeatEdge[];
    const closedGate = { mode: "all" as const, is_open: false, conditions: [{ objective_id: "o1", objective: "Save the princess", statuses: ["complete" as const], current_status: "pending" as const, met: false }] } satisfies QuestRouteGate;
    const graph = toQuestFlowGraph([beat("a", 0, 0), beat("b", 1, 1)], edges, { b: presentation }, new Set(), { e: closedGate });
    expect(graph.edges[0]!.class).toBe("quest-flow-route is-closed is-stranded");
    expect(graph.edges[0]!.data).toMatchObject({ stranded: true });
    expect(graph.nodes[1]!.data!.isGated).toBe(true);
    expect(graph.nodes[0]!.data!.isGated).toBe(false);
  });
});

describe("routeLabelText", () => {
  // Fails if a choice route's authored label (what the party does) is replaced by the target title.
  it("prefers the route's own label and falls back to the target", () => {
    expect(routeLabelText("Bribe the guard", "The gate")).toBe("Bribe the guard");
    expect(routeLabelText(null, "The gate")).toBe("The gate");
    expect(routeLabelText("   ", "The gate")).toBe("The gate");
  });
});
