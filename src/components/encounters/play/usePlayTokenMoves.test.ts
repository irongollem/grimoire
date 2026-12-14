import { computed, effectScope, ref } from "vue";
import { describe, expect, it } from "vitest";
import { OPEN_GROUND, type Cell } from "@/lib/battlemap/movement";
import type { RunCombatant } from "@/types/encounter.types";
import type { PlayTool } from "./playTypes";
import { usePlayTokenMoves, type MoveMapState, type MoveTurnBook } from "./usePlayTokenMoves";

const at = (id: string, x: number, y: number, type: RunCombatant["type"] = "monster") =>
  ({ instance_id: id, type, name: id, faction_id: "f", position: { x, y } }) as RunCombatant;

/** Three tokens on open ground: "turn" has the turn, "friend" stands beside it, "far" is out of the way. */
function table(selected: string | null, extra: RunCombatant[] = []) {
  const moved: [string, Cell][] = [];
  const groups: string[][] = [];
  const tokens = [at("turn", 1, 1), at("friend", 2, 1), at("far", 8, 8), ...extra];
  const state: MoveMapState = {
    placed: computed(() => tokens),
    monsters: computed(() => []),
    activeInstanceId: computed(() => "turn"),
    moveTerrain: computed(() => OPEN_GROUND),
    moveCombatant: (id, position) => {
      moved.push([id, position]);
    },
  };
  const book: MoveTurnBook = { availableMonsters: [], availableNpcs: [], started: false, combatants: [], recordMove: () => {}, undoMove: () => null };
  const moves = effectScope().run(() =>
    usePlayTokenMoves({
      state,
      store: book,
      selectedId: () => selected,
      groupIds: () => [],
      fallbackId: () => "turn",
      bounds: () => ({ cols: 10, rows: 10 }),
      speedOf: () => null,
      canEdit: computed(() => true),
      tool: ref<PlayTool>("move"),
      placing: () => false,
      select: () => {},
      selectGroup: (ids) => {
        groups.push(ids);
      },
    }),
  )!;
  return { moves, moved, groups };
}

describe("usePlayTokenMoves: nothing picked", () => {
  // Bug caught: Escape cleared the pick but the turn-taker's dashed line stayed and the next click moved it.
  it("draws no line for the hover, even though it is somebody's turn", () => {
    const { moves } = table(null);
    moves.hover.value = { x: 5, y: 5 };
    expect(moves.preview.value).toBeNull();
  });

  it("a click on a square moves nobody", () => {
    const { moves, moved } = table(null);
    moves.clickSquare({ x: 5.5, y: 5.5 });
    expect(moved).toEqual([]);
  });

  // The turn-taker's arrows are the one thing the fallback is for.
  it("an arrow key still steps the turn-taker", () => {
    const { moves, moved } = table(null);
    moves.stepSelected(0, 1);
    expect(moved).toEqual([["turn", { x: 1, y: 2 }]]);
  });

  // Bug caught: clearSelection left a hover or a drag line behind for the next render to draw.
  it("clearing the selection also drops the hover and a drag in flight", () => {
    const { moves } = table("turn");
    moves.hover.value = { x: 5, y: 5 };
    expect(moves.preview.value).not.toBeNull();
    moves.clearSelection();
    expect(moves.preview.value).toBeNull();
    moves.onDragPreview("turn", { x: 6, y: 6 });
    expect(moves.preview.value).not.toBeNull();
    moves.clearSelection();
    expect(moves.preview.value).toBeNull();
  });
});

describe("usePlayTokenMoves: landing on an occupied square", () => {
  // Bug caught: a drop on a neighbour stacked two tokens on one square.
  it("a click on an occupied square moves the token to the nearest free one", () => {
    const { moves, moved } = table("turn");
    moves.clickSquare({ x: 8.5, y: 8.5 });
    expect(moved).toHaveLength(1);
    expect(moved[0][1]).not.toEqual({ x: 8, y: 8 });
    expect(Math.hypot(moved[0][1].x - 8, moved[0][1].y - 8)).toBe(1);
  });

  it("the line drawn goes to where the token will land, not to the occupied square", () => {
    const { moves } = table("turn");
    moves.onDragPreview("turn", { x: 8, y: 8 });
    expect(moves.preview.value?.lines[0].to).not.toEqual({ x: 8, y: 8 });
  });

  // Bug caught: the mover's own square counting as taken, so a nudge or a drop back where it stood was pushed away.
  it("a token dropped on its own square stays put", () => {
    const { moves, moved } = table("turn");
    moves.commitMove("turn", { x: 1, y: 1 });
    expect(moved).toEqual([]);
  });

  // Bug caught: the arrow key hopping a neighbour's square by nearest-free instead of stepping onto it.
  it("an arrow step goes exactly one square, even onto a neighbour", () => {
    const { moves, moved } = table("turn");
    moves.stepSelected(1, 0);
    expect(moved).toEqual([["turn", { x: 2, y: 1 }]]);
  });
});

describe("usePlayTokenMoves: a pick of exactly one creature", () => {
  // Bug caught: a Shift-click or box that ended on one creature told the roster "no group", which wiped the DM's ticks.
  it("a Shift-click that leaves one creature picked reports that one, not an empty group", () => {
    const { moves, groups } = table(null);
    moves.onTokenSelect("friend", true);
    expect(groups).toEqual([["friend"]]);
  });

  it("a box around exactly one creature reports that one", () => {
    const { moves, groups } = table(null);
    moves.selectBox({ x: 7, y: 7 }, { x: 9, y: 9 });
    expect(groups).toEqual([["far"]]);
  });
});
