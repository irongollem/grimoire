import { describe, expect, it } from "vitest";
import { nearestFree } from "./nearestFree";

const at = (x: number, y: number, footprint = 1) => ({ position: { x, y }, footprint });
const bounds = { cols: 10, rows: 10 };

describe("nearestFree", () => {
  // Bug caught: a drop on an empty square being nudged anyway.
  it("keeps a free target as it is", () => {
    expect(nearestFree({ target: { x: 4, y: 4 }, footprint: 1, others: [at(0, 0)], bounds })).toEqual({ x: 4, y: 4 });
  });

  // Bug caught: two tokens stacked on one square, the second hidden under the first.
  it("moves a drop on an occupied square to the nearest free one, reading order breaking ties", () => {
    expect(nearestFree({ target: { x: 4, y: 4 }, footprint: 1, others: [at(4, 4)], bounds })).toEqual({ x: 4, y: 3 });
  });

  // Bug caught: only the anchor square counted, so a Large token landed half on top of a neighbour.
  it("clears the whole footprint of a Large token", () => {
    const spot = nearestFree({ target: { x: 4, y: 4 }, footprint: 2, others: [at(5, 5)], bounds });
    expect(spot).not.toEqual({ x: 4, y: 4 });
    const overlap = spot.x < 6 && spot.x + 2 > 5 && spot.y < 6 && spot.y + 2 > 5;
    expect(overlap).toBe(false);
  });

  // Bug caught: Tiny tokens pushed a whole square away although half a square is free.
  it("lets a Tiny token take a free quarter of an occupied square", () => {
    expect(nearestFree({ target: { x: 4.5, y: 4 }, footprint: 0.5, others: [at(4, 4, 0.5)], bounds })).toEqual({ x: 4.5, y: 4 });
    const crowded = nearestFree({ target: { x: 4, y: 4 }, footprint: 0.5, others: [at(4, 4, 0.5)], bounds });
    expect(Math.hypot(crowded.x - 4, crowded.y - 4)).toBe(0.5);
  });

  // Bug caught: a token pushed off the picture when the corner is crowded.
  it("never lands past the map's edge", () => {
    const spot = nearestFree({ target: { x: 0, y: 0 }, footprint: 1, others: [at(0, 0)], bounds });
    expect(spot).toEqual({ x: 1, y: 0 });
    const big = nearestFree({ target: { x: 9, y: 9 }, footprint: 2, others: [], bounds });
    expect(big.x + 2).toBeLessThanOrEqual(10);
    expect(big.y + 2).toBeLessThanOrEqual(10);
  });

  // Bug caught: the mover's own square blocking it (the caller leaves it out of `others`).
  it("is not blocked by a space nobody lists, such as the mover's own", () => {
    expect(nearestFree({ target: { x: 2, y: 2 }, footprint: 1, others: [], bounds })).toEqual({ x: 2, y: 2 });
  });
});
