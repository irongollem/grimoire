import { describe, expect, it } from "vitest";
import { boxInFrame, roomBoxFraction, roomCardPosition } from "./roomCardAnchor";
import type { GridCalibration } from "@/types/location.types";

// 10 cells across a 1000x1000 image: one cell is 0.1 of each side.
const cal = { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0, origin_cell_x: 0, origin_cell_y: 0 } as GridCalibration;
const free = { x: 0, y: 0, width: 1000, height: 800 };
const card = { width: 200, height: 60 };

describe("roomBoxFraction", () => {
  // Bug: the box taken from one cell (or the centroid) instead of every cell, so an L-shaped room's card sat off it.
  it("spans every cell of an L-shaped room", () => {
    const box = roomBoxFraction(["2,3", "3,3", "2,4"], cal, 1000, 1000);
    expect(box?.x).toBeCloseTo(0.2);
    expect(box?.y).toBeCloseTo(0.3);
    expect(box?.width).toBeCloseTo(0.2);
    expect(box?.height).toBeCloseTo(0.2);
  });

  it("has no box for a region with no cells", () => {
    expect(roomBoxFraction([], cal, 1000, 1000)).toBeNull();
  });
});

describe("boxInFrame", () => {
  // Bug: the pose ignored, so the card stayed put while the map was panned or zoomed.
  it("follows the map's position and zoom", () => {
    const box = { x: 0.2, y: 0.3, width: 0.2, height: 0.2 };
    expect(boxInFrame(box, { width: 1000, height: 1000 }, { tx: 50, ty: -20, scale: 0.5 })).toEqual({ x: 150, y: 130, width: 100, height: 100 });
  });
});

describe("roomCardPosition", () => {
  const room = { x: 400, y: 300, width: 200, height: 100 };

  it("sits centred just above the room", () => {
    expect(roomCardPosition(room, card, free, 10)).toEqual({ x: 400, y: 230, below: false });
  });

  // Bug: the card cut off by the top of the free rect when the room is at the map's top.
  it("flips below the room when there is no room above", () => {
    expect(roomCardPosition({ ...room, y: 40 }, card, free, 10)).toEqual({ x: 400, y: 150, below: true });
  });

  // Bug: a room at the left edge pushed its card out of the free rect.
  it("shifts sideways to stay inside the free rect", () => {
    expect(roomCardPosition({ ...room, x: 0, width: 40 }, card, free, 10).x).toBe(0);
    expect(roomCardPosition({ ...room, x: 980, width: 40 }, card, free, 10).x).toBe(800);
  });

  // Boundary: exactly enough room above counts as above.
  it("stays above when the card just touches the free rect's top", () => {
    expect(roomCardPosition({ ...room, y: 70 }, card, free, 10).below).toBe(false);
    expect(roomCardPosition({ ...room, y: 69 }, card, free, 10).below).toBe(true);
  });
});
