import { beforeAll, describe, expect, it } from "vitest";
import { stage } from "@/mapwright/lib/hash";
import { spied, viewAt } from "@/mapwright/lib/ink/land/landDrawKit";
import { CANVAS_UNIT, fieldOf, spotsOf, tierAt, type LevelRule } from "@/mapwright/lib/ink/land/landStampKit";
import type { LandSettlement } from "@/mapwright/public/land";

const ST = stage("test.land.spot");
const RULE: LevelRule = { cell: 25 * CANVAS_UNIT, levels: 6, minU: 14, fullU: 26, outU: 38, deadU: 70 };
const at = (cx: number, cy: number, width: number) => spied({ view: viewAt(cx, cy, width) }).draw;
const keyOf = (s: { x: number; y: number; level: number }) => `${s.level}:${s.x}:${s.y}`;

// The first view grows the land every later one reads: setup, with its own time, or a busy machine times out whichever
// test happens to run first.
beforeAll(() => void at(0, 0, 400_000), 60_000);

describe("the spots a view's stamps stand at", () => {
  it("do not move when the view pans, by a cell or by a little", () => {
    // Bug: a cell index counted from the view's own corner, so a pan reshuffles every mountain and tree.
    const cell = RULE.cell;
    const a = spotsOf(at(0, 0, 400_000), RULE, ST, 0);
    for (const shift of [cell, 3 * cell, 0.37 * cell]) {
      const b = new Set(spotsOf(at(shift, shift / 2, 400_000), RULE, ST, 0).map(keyOf));
      const shared = a.filter((s) => Math.abs(s.x - shift) < 150_000 && Math.abs(s.y - shift / 2) < 100_000);
      expect(shared.length).toBeGreaterThan(30);
      expect(shared.filter((s) => !b.has(keyOf(s)))).toEqual([]);
    }
  });

  it("only add finer spots when the view narrows: no coarse spot moves, and none appears from nowhere", () => {
    // Bug: a level whose lattice is re-seeded by the zoom, so a zoom moves every spot it keeps.
    const wide = spotsOf(at(0, 0, 600_000), RULE, ST, 0);
    const near = spotsOf(at(0, 0, 300_000), RULE, ST, 0);
    const wideOne = new Set(wide.filter((s) => s.level === 0).map(keyOf));
    expect(wideOne.size).toBeGreaterThan(100);
    expect(near.filter((s) => s.level === 0 && !wideOne.has(keyOf(s)))).toEqual([]);
    expect(wide.some((s) => s.level === 1)).toBe(false);
    expect(near.some((s) => s.level === 1)).toBe(true);
  });

  it("let a finer level grow in from nothing, and a coarser one thin out until none is left", () => {
    // Bug: a level that appears at full size (a pop) or that vanishes at once.
    const grow = (width: number) => spotsOf(at(0, 0, width), RULE, ST, 0).filter((s) => s.level === 1).map((s) => s.grow)[0] ?? 0;
    // Level 1's cell is 5 km: it is 14 units wide at 570 km, and 26 at 307 km.
    expect(grow(560_000)).toBeLessThan(0.05);
    expect(grow(440_000)).toBeGreaterThan(grow(560_000));
    expect(grow(300_000)).toBeCloseTo(1, 5);
    const coarse = (width: number) => spotsOf(at(0, 0, width), RULE, ST, 0).filter((s) => s.level === 0).length;
    expect(coarse(400_000)).toBeGreaterThan(coarse(330_000));
    expect(coarse(330_000)).toBeGreaterThan(coarse(260_000));
    expect(coarse(260_000)).toBeGreaterThan(0);
    expect(coarse(200_000)).toBe(0);
    // The same view with no thinning keeps every cell's spot, so the thinned level must hold fewer, not just a smaller view.
    const whole = (width: number) => spotsOf(at(0, 0, width), { ...RULE, outU: 1e6, deadU: 2e6 }, ST, 0).filter((s) => s.level === 0).length;
    expect(coarse(260_000)).toBeLessThan(whole(260_000) * 0.8);
  });

  it("are not asked for by a view too wide to hold them", () => {
    // Bug: a degenerate view (a sheet a million kilometres wide) walking millions of cells.
    const rule = { ...RULE, minU: 0, fullU: 1, outU: 1e9, deadU: 2e9 };
    const spots = spotsOf(at(0, 0, 1e9), rule, ST, 0);
    expect(spots.length).toBeLessThan(2_000_000);
  });
});

describe("the ground under a spot", () => {
  it("is read nowhere off the sheet", () => {
    // Bug: a stamp stood in the margin of sea the grid keeps round the sheet, or off the grid's edge.
    const field = fieldOf(at(0, 0, 640_000));
    expect(field.at(-320_001, 0)).toBe(false);
    expect(field.at(0, 226_001)).toBe(false);
    expect(field.at(0, 0)).toBe(true);
  });
});

describe("the tier a place shows at a year", () => {
  const place = (tier: 0 | 1 | 2 | 3, born: number) => ({ tier, born }) as LandSettlement;
  it("is a village at its founding and grows a tier each fifth of a year, up to its own", () => {
    // Bug: a place that is a city the day it is founded, so the year slider grows nothing.
    const city = place(2, 0.3);
    expect(tierAt(city, 0.29)).toBe(-1);
    expect(tierAt(city, 0.3)).toBe(0);
    expect(tierAt(city, 0.49)).toBe(0);
    expect(tierAt(city, 0.5)).toBe(1);
    expect(tierAt(city, 0.71)).toBe(2);
    expect(tierAt(city, 1)).toBe(2);
    expect(tierAt(place(0, 0.1), 1)).toBe(0);
  });
});
