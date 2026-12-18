import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMapBrush } from "@/mapwright/composables/useMapBrush";
import { LAND_BRUSH, TOWN_BRUSH } from "@/mapwright/lib/brush/palettes";
import { MAX_STROKES } from "@/mapwright/public/strokeLimits";
import type { LandStrokeKind, Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

const SLOP = { tapSlopMetres: 5 };

function setup(start: Stroke<TownStrokeKind>[] = []) {
  let strokes = start;
  let ids = 0;
  const commit = vi.fn((next: Stroke<TownStrokeKind>[]) => {
    strokes = next;
  });
  const brush = useMapBrush({ palette: TOWN_BRUSH, strokes: () => strokes, commit, newId: () => `n${++ids}` });
  brush.on.value = true;
  const drag = (...points: Point[]) => {
    brush.begin(points[0], SLOP);
    points.slice(1).forEach(brush.to);
    brush.end();
  };
  const tap = (point: Point) => drag(point);
  return { brush, commit, drag, tap, now: () => strokes };
}

const lake: Stroke<TownStrokeKind> = { id: "lake", kind: "water", radius: 60, paths: [[[0, 0]]] };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("painting", () => {
  it("a drag paints one stroke and selects it", () => {
    // Bug: a stroke per move, or nothing selected to delete or extend.
    const { brush, commit, drag, now } = setup();
    drag([0, 0], [100, 0], [200, 0]);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(now()).toEqual([{ id: "n1", kind: "water", radius: 30, paths: [[[0, 0], [200, 0]]] }]);
    expect(brush.selectedId.value).toBe("n1");
    expect(brush.draft.value).toBeNull();
  });

  it("does nothing while the brush is off", () => {
    // Bug: scrolling or panning the sheet paints water.
    const { brush, drag, commit } = setup();
    brush.on.value = false;
    drag([0, 0], [100, 0]);
    expect(commit).not.toHaveBeenCalled();
  });

  it("turning the brush off, or cancelling, drops the stroke in flight", () => {
    // Bug: a cancelled pointer (palm, Escape) still painting on the next release.
    const { brush, commit } = setup();
    brush.begin([0, 0], SLOP);
    brush.to([100, 0]);
    brush.on.value = false;
    brush.end();
    brush.on.value = true;
    brush.begin([0, 0], SLOP);
    brush.to([100, 0]);
    brush.cancel();
    vi.advanceTimersByTime(1000);
    expect(brush.draft.value).toBeNull();
    brush.end();
    expect(commit).not.toHaveBeenCalled();
  });

  it("a second finger does not restart the stroke", () => {
    // Bug: a resting palm moving the start of the line.
    const { brush, now } = setup();
    brush.begin([0, 0], SLOP);
    brush.to([100, 0]);
    brush.begin([500, 500], SLOP);
    brush.end();
    expect(now()[0].paths[0]).toEqual([[0, 0], [100, 0]]);
  });

  it("a river too short is refused and says so", () => {
    // Bug: a silent nothing, or a stub of river.
    const { brush, commit, drag } = setup();
    brush.kind.value = "river";
    drag([0, 0], [30, 0]);
    expect(commit).not.toHaveBeenCalled();
    expect(brush.refused.value).toBe("tooShort");
    drag([0, 0], [200, 0]);
    expect(brush.refused.value).toBeNull();
  });

  it("says the recipe is full instead of painting", () => {
    // Bug: a commit of null, or the stroke dropped later by the parser.
    const { brush, commit, drag } = setup(
      Array.from({ length: MAX_STROKES }, (_, i) => ({ ...lake, id: `s${i}` })),
    );
    drag([0, 0], [100, 0]);
    expect(commit).not.toHaveBeenCalled();
    expect(brush.refused.value).toBe("full");
    expect(brush.canUndo.value).toBe(false);
  });
});

describe("the footprint", () => {
  it("shows the fitted shape after 150 ms of rest and drops it on moving again", () => {
    // Bug: a fit computed on every move, or a stale fit shown over a longer line.
    const { brush } = setup();
    brush.begin([0, 0], SLOP);
    brush.to([50, 1]);
    vi.advanceTimersByTime(100);
    brush.to([100, 0]);
    vi.advanceTimersByTime(149);
    expect(brush.draft.value?.fitted).toBeNull();
    vi.advanceTimersByTime(1);
    expect(brush.draft.value?.fitted).toEqual([[0, 0], [100, 0]]);
    expect(brush.draft.value?.raw).toEqual([[0, 0], [50, 1], [100, 0]]);
    brush.to([100, 100]);
    expect(brush.draft.value?.fitted).toBeNull();
  });
});

describe("tapping", () => {
  it("selects the stroke under it without painting", () => {
    // Bug: a dab piled onto the shape the DM meant to pick. 4 m of jitter is still a tap.
    const { brush, commit, drag } = setup([lake]);
    drag([0, 0], [4, 0]);
    expect(commit).not.toHaveBeenCalled();
    expect(brush.selectedId.value).toBe("lake");
  });

  it("is a drag from the slop on, even if the pointer comes back", () => {
    // Bug: a loop round a lake read as a tap.
    const { commit, drag } = setup([lake]);
    drag([0, 0], [5, 0], [0, 0]);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("on bare ground dabs an area and lets the selection go", () => {
    // Bug: the dab left selected, or the old selection kept.
    const { brush, tap, now } = setup([lake]);
    tap([0, 0]);
    tap([500, 0]);
    expect(now().map((s) => s.paths)).toEqual([[[[0, 0]]], [[[500, 0]]]]);
    expect(brush.selectedId.value).toBeNull();
  });

  it("on bare ground only deselects for a line", () => {
    // Bug: a one-point cliff, or a "too short" complaint for a tap meant to deselect.
    const { brush, tap, commit } = setup([lake]);
    tap([0, 0]);
    brush.kind.value = "cliff";
    tap([500, 0]);
    expect(commit).not.toHaveBeenCalled();
    expect(brush.selectedId.value).toBeNull();
    expect(brush.refused.value).toBeNull();
  });
});

describe("Extend selected", () => {
  it("adds to the selected stroke in its own kind and size, whatever the controls held", () => {
    // Bug: a second stroke, or forest painted onto a lake.
    const { brush, tap, drag, now } = setup([lake]);
    tap([0, 0]);
    brush.kind.value = "forest";
    brush.mode.value = "extend";
    expect([brush.kind.value, brush.radius.value]).toEqual(["water", 60]);
    brush.kind.value = "cliff";
    brush.resize(1);
    brush.radius.value = 200;
    drag([10, 0], [300, 0]);
    expect(now()).toHaveLength(1);
    expect(now()[0].paths).toEqual([[[0, 0]], [[10, 0], [300, 0]]]);
    expect(brush.selectedId.value).toBe("lake");
    // None of the tries while extending changed the brush's own settings.
    brush.mode.value = "new";
    expect([brush.kind.value, brush.radius.value]).toEqual(["forest", 40]);
  });

  it("a dab on bare ground extends and stays selected", () => {
    // Bug: the second dab starting a new lake.
    const { brush, tap, now } = setup([lake]);
    tap([0, 0]);
    brush.mode.value = "extend";
    tap([500, 0]);
    expect(now()[0].paths).toHaveLength(2);
    expect(brush.selectedId.value).toBe("lake");
    expect(brush.mode.value).toBe("extend");
  });

  it("is New shape again with nothing selected", () => {
    // Bug: a disabled choice still in force, so painting goes nowhere.
    const { brush, drag, now } = setup();
    brush.mode.value = "extend";
    expect(brush.mode.value).toBe("new");
    drag([0, 0], [100, 0]);
    expect(now()).toHaveLength(1);
  });
});

describe("undo and delete", () => {
  it("undo steps back through paint and delete, then stops", () => {
    // Bug: undo restoring the current list, or committing undefined at the start.
    const { brush, tap, drag, commit, now } = setup([lake]);
    drag([500, 0], [600, 0]);
    tap([0, 0]);
    brush.remove();
    expect(now().map((s) => s.id)).toEqual(["n1"]);
    expect(brush.selectedId.value).toBeNull();
    brush.undo();
    expect(now().map((s) => s.id)).toEqual(["lake", "n1"]);
    brush.undo();
    expect(now()).toEqual([lake]);
    expect(brush.canUndo.value).toBe(false);
    commit.mockClear();
    brush.undo();
    expect(commit).not.toHaveBeenCalled();
  });

  it("undo drops the selection of the stroke it takes away", () => {
    // Bug: Delete and Extend enabled for a stroke that is gone.
    const { brush, drag } = setup();
    drag([0, 0], [100, 0]);
    brush.undo();
    expect(brush.selectedId.value).toBeNull();
  });

  it("delete with nothing selected does nothing", () => {
    // Bug: an empty undo step, or every stroke removed.
    const { brush, commit } = setup([lake]);
    brush.remove();
    expect(commit).not.toHaveBeenCalled();
    expect(brush.canUndo.value).toBe(false);
  });

  it.each(["undo", "remove"] as const)("%s drops a stroke in flight", (action) => {
    // Bug: a key press mid-drag, then the release painting over the list just changed.
    const { brush, drag, commit } = setup();
    drag([0, 0], [100, 0]);
    brush.begin([0, 900], SLOP);
    brush.to([200, 900]);
    brush[action]();
    commit.mockClear();
    brush.end();
    expect(commit).not.toHaveBeenCalled();
  });

  it("reset forgets the history of a recipe that was replaced", () => {
    // Bug: undo writing the old place's strokes over a reloaded one.
    const { brush, drag } = setup();
    drag([0, 0], [100, 0]);
    brush.reset();
    expect(brush.canUndo.value).toBe(false);
    expect(brush.selectedId.value).toBeNull();
  });
});

describe("Extend selected on the shape itself", () => {
  it("dabs it larger", () => {
    // Bug: a tap inside the selected lake only selecting it again, so it can never be dabbed bigger.
    const { brush, drag, now } = setup([lake]);
    drag([0, 0], [0, 0]);
    brush.mode.value = "extend";
    drag([20, 0], [20, 0]);
    expect(now()).toEqual([{ ...lake, paths: [...lake.paths, [[20, 0]]] }]);
    expect(brush.selectedId.value).toBe("lake");
  });
});

describe("size", () => {
  it.each([
    ["water", 1, 40],
    ["river", -1, 10],
  ] as const)("%s steps %d to %d and each kind keeps its own", (kind, direction, size) => {
    // Bug: one size shared by a 4 m river and a 300 m lake.
    const { brush } = setup();
    brush.kind.value = kind;
    brush.resize(direction);
    expect(brush.radius.value).toBe(size);
    brush.kind.value = "forest";
    expect(brush.radius.value).toBe(40);
    brush.kind.value = kind;
    expect(brush.radius.value).toBe(size);
  });

  it("stops at both ends", () => {
    // Bug: a negative radius, which the parser drops.
    const { brush } = setup();
    brush.radius.value = 10_000;
    expect(brush.radius.value).toBe(300);
    brush.radius.value = 10;
    brush.resize(-1);
    expect(brush.radius.value).toBe(10);
  });
});

describe("a land", () => {
  function land() {
    let strokes: Stroke<LandStrokeKind>[] = [];
    const brush = useMapBrush({
      palette: LAND_BRUSH,
      strokes: () => strokes,
      commit: (next) => (strokes = next),
      newId: () => "r",
    });
    brush.on.value = true;
    return { brush, now: () => strokes };
  }

  it("opens on a land kind at a size for a land", () => {
    // Bug: the town's "water" at 30 m painted onto a 640 km sheet.
    const { brush } = land();
    expect([brush.kind.value, brush.radius.value]).toEqual(["land", 16_000]);
    brush.resize(1);
    expect(brush.radius.value).toBe(18_000);
  });

  it("dabs a range, which is an area and not a line", () => {
    // Bug: a range treated like a river, so a tap makes no peak.
    const { brush, now } = land();
    brush.kind.value = "range";
    brush.begin([100_000, -50_000], SLOP);
    brush.end();
    expect(now()).toEqual([{ id: "r", kind: "range", radius: 12_000, paths: [[[100_000, -50_000]]] }]);
  });
});
