import { describe, expect, it } from "vitest";
import { drawSketch } from "@/mapwright/lib/ink/sketch";
import type { Packed, TownSnapshot } from "@/mapwright/lib/town/growth";

const none: Packed = { xy: new Float32Array(0), ends: new Uint32Array(0) };
/* Two houses, one of the first hamlet and one of the late city. */
const houses: Packed = { xy: Float32Array.from([0, 0, 8, 0, 8, 8, 40, 0, 48, 0, 48, 8]), ends: Uint32Array.from([3, 6]) };
const snapshot: TownSnapshot = { stage: "town", centre: [0, 0], crossing: null, water: none, roads: none, lanes: none, houses, born: Float32Array.from([0.01, 0.99]), walls: houses, wallBorn: Float32Array.from([0.99, 0.99]) };

function housesDrawn(stage: TownSnapshot["stage"], souls: number): number {
  let corners = 0;
  const ctx = { beginPath: () => (corners = 0), moveTo: () => corners++, lineTo: () => corners++, closePath() {}, fill() {}, stroke() {}, fillRect() {} };
  const fills: number[] = [];
  ctx.fill = () => void fills.push(corners);
  drawSketch({ getContext: () => ctx } as unknown as HTMLCanvasElement, { ...snapshot, stage }, { souls, hand: "surveyor" });
  return fills.at(-1)! / 3;
}

function wallsDrawn(souls: number): number {
  let lines = 0;
  let stroked = 0;
  const ctx = { beginPath: () => (lines = 0), moveTo: () => lines++, lineTo() {}, closePath() {}, fill() {}, stroke: () => (stroked = lines), fillRect() {} };
  drawSketch({ getContext: () => ctx } as unknown as HTMLCanvasElement, snapshot, { souls, hand: "surveyor" });
  return stroked;
}

describe("the sketch of a growing town", () => {
  it("shows only the houses the town has at its size (bug: every town sketched as the city it could become)", () => {
    expect(housesDrawn("town", 400)).toBe(1);
    expect(housesDrawn("town", 50_000)).toBe(2);
  });

  it("raises no wall before its day (bug: a town ringed by the walls of the city it could become)", () => {
    expect(wallsDrawn(400)).toBe(0);
    expect(wallsDrawn(50_000)).toBe(2);
  });

  it("shows a village on the way to a city (bug: the village step no different from the town)", () => {
    expect(housesDrawn("village", 50_000)).toBe(1);
  });
});
