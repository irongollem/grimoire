import { describe, expect, it } from "vitest";
import { placeAll } from "./placeAll";

const kids = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `Place ${i}` }));
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("placeAll", () => {
  // Bug: two ghosts (or a ghost and a pin already on the map) piled on one spot.
  it("keeps every ghost a gap from the others and from pins already there", () => {
    const placed = [{ x: 0.5, y: 0.5 }];
    const { ghosts } = placeAll({ children: kids(12), placed, gap: 0.08 });
    expect(ghosts).toHaveLength(12);
    const all = [...placed, ...ghosts];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(dist(all[i], all[j])).toBeGreaterThanOrEqual(0.08 - 1e-9);
  });

  // Bug: a random spread, so Cancel then Place all again moved every ghost.
  it("gives the same ghosts for the same input", () => {
    expect(placeAll({ children: kids(8), placed: [] })).toEqual(placeAll({ children: kids(8), placed: [] }));
  });

  // Bug: ghosts spread outside the usable area.
  it("stays inside the bounds", () => {
    const bounds = { x0: 0.2, y0: 0.3, x1: 0.4, y1: 0.5 };
    for (const g of placeAll({ children: kids(5), placed: [], bounds, gap: 0.02 }).ghosts) {
      expect(g.x).toBeGreaterThanOrEqual(0.2);
      expect(g.x).toBeLessThanOrEqual(0.4);
      expect(g.y).toBeGreaterThanOrEqual(0.3);
      expect(g.y).toBeLessThanOrEqual(0.5);
    }
  });

  // Bug: a place inside another unplaced place given its own pin on this map (frame 11, "Mill cellar (under Raven Mill)").
  it("leaves a place that sits under another unplaced one, and says which", () => {
    const children = [{ id: "mill", name: "Raven Mill" }, { id: "cellar", name: "Mill cellar", underId: "mill" }];
    const { ghosts, leftOver } = placeAll({ children, placed: [] });
    expect(ghosts.map((g) => g.id)).toEqual(["mill"]);
    expect(leftOver).toEqual([{ id: "cellar", name: "Mill cellar", reason: "under Raven Mill" }]);
  });

  // Bug: a child under a place that is already on the map (not in the list) wrongly left over.
  it("spreads a place whose parent is not among those being placed", () => {
    const { ghosts, leftOver } = placeAll({ children: [{ id: "a", name: "A", underId: "already-pinned" }], placed: [] });
    expect(ghosts).toHaveLength(1);
    expect(leftOver).toEqual([]);
  });

  // Bug: a full map made to overlap instead of leaving the rest over.
  it("leaves over what has no room instead of overlapping", () => {
    const { ghosts, leftOver } = placeAll({ children: kids(30), placed: [], bounds: { x0: 0, y0: 0, x1: 0.1, y1: 0.1 }, gap: 0.05 });
    expect(ghosts.length + leftOver.length).toBe(30);
    expect(leftOver.length).toBeGreaterThan(0);
    expect(leftOver.every((l) => l.reason === "no room left")).toBe(true);
  });

  // Bug: a named match moved off its building, or counted as spread.
  it("puts an anchored child exactly on its anchor and marks it matched", () => {
    const { ghosts } = placeAll({ children: kids(2), placed: [], anchors: new Map([["c1", { x: 0.7, y: 0.2 }]]) });
    expect(ghosts.find((g) => g.id === "c1")).toEqual({ id: "c1", x: 0.7, y: 0.2, matched: true });
    expect(ghosts.find((g) => g.id === "c0")?.matched).toBe(false);
  });
});
