import { describe, expect, it } from "vitest";
import { closeUpView, cutHandles, sideLabel, useMapCut } from "@/mapwright/composables/useMapCut";
import { METRES_PER_SQUARE as M, type CutFrame } from "@/mapwright/lib/cut/frame";
import type { Point } from "@/mapwright/public/types";

// One CSS px is half a metre; a finger may wobble 2 m.
const PRESS = { tapSlopMetres: 2, metresPerPixel: 0.5 };

function tool(frame?: CutFrame) {
  const cut = useMapCut();
  cut.on.value = true;
  if (frame) {
    cut.setSquares(frame.squares);
    cut.begin([frame.cx, frame.cy], PRESS);
    cut.end();
  }
  const drag = (from: Point, to: Point) => {
    cut.begin(from, PRESS);
    cut.to(to);
    cut.end();
  };
  return { cut, drag };
}

const at = (squares: number): CutFrame => ({ cx: 100, cy: 100, squares });

describe("useMapCut", () => {
  it("places a square of 24 centred on a tap, a wobble included", () => {
    const { drag, cut } = tool();
    drag([10, 20], [11, 20]);
    expect(cut.frame.value).toEqual({ cx: 10, cy: 20, squares: 24 });
  });

  it("draws a whole number of squares from the press toward the drag, in any direction", () => {
    const { drag, cut } = tool();
    // 30.2 squares across, 10 down: the longer side wins and is snapped.
    drag([100, 100], [100 - 30.2 * M, 100 + 10 * M]);
    expect(cut.frame.value?.squares).toBe(30);
    expect(cut.frame.value?.cx).toBeCloseTo(100 - 15 * M);
    expect(cut.frame.value?.cy).toBeCloseTo(100 + 15 * M);
  });

  // 60 ft and 400 ft a side.
  it.each([
    [3, 12],
    [200, 80],
  ])("holds a drag of %i squares to %i", (dragged, held) => {
    const { drag, cut } = tool();
    drag([0, 0], [dragged * M, 0]);
    expect(cut.frame.value?.squares).toBe(held);
  });

  it("moves the frame by a drag inside it, and draws anew by one outside it", () => {
    const { drag, cut } = tool(at(24));
    drag([105, 100], [125, 90]);
    expect(cut.frame.value).toEqual({ cx: 120, cy: 90, squares: 24 });
    drag([300, 300], [300 + 14 * M, 300]);
    expect(cut.frame.value?.squares).toBe(14);
  });

  it("resizes from a corner handle against the opposite corner", () => {
    const { drag, cut } = tool(at(24));
    const half = 12 * M;
    // The top left handle, pulled out by 6 squares: the bottom right corner stays put.
    drag([100 - half, 100 - half], [100 - half - 6 * M, 100 - half]);
    const next = cut.frame.value!;
    expect(next.squares).toBe(30);
    expect(next.cx + (next.squares * M) / 2).toBeCloseTo(100 + half);
    expect(next.cy + (next.squares * M) / 2).toBeCloseTo(100 + half);
  });

  it("stops a handle at the smallest side rather than turning the frame inside out", () => {
    const { drag, cut } = tool(at(24));
    const half = 12 * M;
    drag([100 + half, 100 + half], [-500, -500]);
    expect(cut.frame.value?.squares).toBe(12);
    expect(cut.frame.value?.cx).toBeCloseTo(100 - half + 6 * M);
  });

  it("stands the handles outside a frame small on screen, leaving it to be moved", () => {
    // 12 squares at 0.5 m a px is 37 px across.
    const half = 6 * M;
    expect(cutHandles(at(12), 0.5)[0].at).toEqual([100 - half - 6, 100 - half - 6]);
    expect(cutHandles(at(80), 0.5)[0].at).toEqual([100 - 40 * M, 100 - 40 * M]);
    const { drag, cut } = tool(at(12));
    drag([100 - half + 1, 100 - half + 1], [100, 100]);
    expect(cut.frame.value?.squares).toBe(12);
  });

  it("leaves the frame alone on a tap on a handle", () => {
    const { drag, cut } = tool(at(24));
    drag([100 + 12 * M, 100 + 12 * M], [100 + 12 * M, 100 + 12 * M]);
    expect(cut.frame.value).toEqual(at(24));
  });

  it("puts the frame and size back when the browser takes the pointer", () => {
    const { cut } = tool(at(24));
    cut.begin([300, 300], PRESS);
    cut.to([300 + 50 * M, 300]);
    cut.cancel();
    expect(cut.frame.value).toEqual(at(24));
    expect(cut.squares.value).toBe(24);
    expect(cut.dragging.value).toBe(false);
  });

  it("takes no pointer while put away", () => {
    const cut = useMapCut();
    cut.begin([0, 0], PRESS);
    cut.end();
    expect(cut.frame.value).toBeNull();
  });

  it("remembers the last size for the next tap", () => {
    const { drag, cut } = tool(at(40));
    cut.drop();
    drag([0, 0], [0, 0]);
    expect(cut.frame.value?.squares).toBe(40);
  });

  it("moves by squares, and holds a set size to the limits", () => {
    const { cut } = tool(at(12));
    cut.moveBy(-1, 5);
    expect(cut.frame.value).toEqual({ cx: 100 - M, cy: 100 + 5 * M, squares: 12 });
    cut.setSquares(10);
    expect(cut.squares.value).toBe(12);
    cut.setSquares(82);
    expect(cut.squares.value).toBe(80);
  });

  it("measures in feet, or in metres at 1.5 m a square, and shows ground round the frame", () => {
    expect(sideLabel(24, "feet")).toBe("120 ft");
    expect(sideLabel(24, "metres")).toBe("36 m");
    expect(closeUpView(at(24)).width).toBeGreaterThan(24 * M);
  });
});
