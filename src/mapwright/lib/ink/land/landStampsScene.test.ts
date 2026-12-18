import { describe, expect, it } from "vitest";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { buildLandScene } from "@/mapwright/lib/ink/land/landScene";
import { digest, landInput, landOptions, testLand, withRealms } from "@/mapwright/lib/ink/land/landSceneKit";
import { viewAt } from "@/mapwright/lib/ink/land/landDrawKit";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { landDetail } from "@/mapwright/lib/land/detail";
import { rolledLand } from "@/mapwright/lib/land/landKit";
import { DEFAULT_MOOD, HANDS, type Hand } from "@/mapwright/public/ink";

const realmed = withRealms(testLand());
const scene = (over: Parameters<typeof landInput>[0] = {}) => buildLandScene(landInput({ model: realmed, ...over }));
const as = (hand: Hand) => scene({ options: landOptions({ hand }) });

describe("what stands on a land, drawn", () => {
  it("changes with the hand and never the map", () => {
    // Bug: a stamp that writes back into the model (a jitter kept on a settlement), or a hand that draws the same.
    const before = digest(realmed);
    const inks = HANDS.map((hand) => digest(as(hand).layers.ink));
    expect(digest(realmed)).toBe(before);
    expect(new Set(inks).size).toBe(HANDS.length);
  });

  it("is the same ink under every paint: only the wash is the paint's", () => {
    // Bug: a colour (a crown's green, a roof's red, a mountain's flank) laid in the ink layer, so a paint change moves lines.
    const inks = (["watercolour", "flat", "ink"] as const).map((paint) => digest(scene({ options: landOptions({ paint }) }).layers.ink));
    expect(inks[0]).toBe(inks[1]);
    expect(inks[1]).toBe(inks[2]);
    const washes = (["watercolour", "flat", "ink"] as const).map((paint) => scene({ options: landOptions({ paint }) }).layers.wash.length);
    expect(washes[0]).toBeGreaterThan(500);
    expect(washes[2]).toBeGreaterThan(0);
  });

  it("is drawn in the night's ink at night and the day's by day", () => {
    // Bug: stamps and symbols in the hand's day ink on a dark sheet, where they cannot be read.
    const lines = (light: "day" | "night") => {
      const spec = moodSpec({ ...DEFAULT_MOOD, light }, HAND_SPECS.quill).hand.ink;
      const ops = scene({ options: landOptions({ hand: "quill", mood: { ...DEFAULT_MOOD, light } }) }).layers.ink;
      return ops.filter((op) => op.t !== "image" && op.t !== "radial" && op.t !== "glyph" && op.rgb[0] === spec[0] && op.rgb[1] === spec[1] && op.rgb[2] === spec[2]).length;
    };
    expect(lines("night")).toBeGreaterThan(500);
    expect(lines("day")).toBeGreaterThan(500);
    const night = moodSpec({ ...DEFAULT_MOOD, light: "night" }, HAND_SPECS.quill).hand.ink;
    const day = moodSpec(DEFAULT_MOOD, HAND_SPECS.quill).hand.ink;
    const own = (light: "day" | "night", ink: readonly number[]) => scene({ options: landOptions({ hand: "quill", mood: { ...DEFAULT_MOOD, light } }) }).layers.ink.filter((op) => op.t === "fill" && !op.erase && op.rgb[0] === ink[0]).length;
    expect(own("night", day)).toBeLessThan(own("night", night));
  });

  it("costs a bounded number of ops: the whole land, and a region window", () => {
    // Bug: a stamp per op, so a forest costs a hundred thousand and the sheet stalls.
    const t0 = Date.now();
    const whole = scene({ seed: 7 });
    const wholeMs = Date.now() - t0;
    expect(whole.counts.ops).toBeLessThan(5_000);
    const view = viewAt(-120_000, 20_000, 70_000);
    const detail = landDetail(realmed, rolledLand(), view);
    const t1 = Date.now();
    const region = scene({ view, detail });
    const regionMs = Date.now() - t1;
    expect(region.counts.ops).toBeLessThan(12_000);
    console.info(`land stamps: whole land ${whole.counts.ops} ops in ${wholeMs} ms, region ${region.counts.ops} ops in ${regionMs} ms`);
  });

  it("is stable: one digest of the ink for each hand", () => {
    // Bug: a draw that reads a clock, a counter or an unseeded random, so a redraw changes the map. The numbers move
    // with the generator (a change to the land's ground moves every one): re-pin them from this test's own output. The
    // names are left out: a stamp's pin should not move with a name.
    expect(HANDS.map((hand) => digest(scene({ options: landOptions({ hand, labels: false }) }).layers.ink))).toEqual(PINS);
  });
});

const PINS: number[] = [3226577890, 3231265233, 432273759];
