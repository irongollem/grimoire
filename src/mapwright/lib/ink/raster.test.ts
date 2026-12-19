import { describe, expect, it } from "vitest";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { playLayer } from "@/mapwright/lib/ink/raster";
import type { Ctx2D, ImageSource } from "@/mapwright/lib/ink/raster";
import type { FontSpec, Op } from "@/mapwright/lib/ink/types";

interface State {
  fillStyle: unknown;
  lineWidth: number;
  globalAlpha: number;
  globalCompositeOperation: string;
  font: string;
  dash: number[];
  transform: number[];
  clipped: boolean;
}

interface Call {
  name: string;
  args: unknown[];
  state: State;
}

/** Records every call with the state it was made in, and keeps `save`/`restore` as a canvas does. */
function recorder() {
  const calls: Call[] = [];
  let state: State = {
    fillStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    font: "",
    dash: [],
    transform: [1, 0, 0, 1, 0, 0],
    clipped: false,
  };
  const stack: State[] = [];
  const effects: Record<string, (args: unknown[]) => void> = {
    save: () => stack.push({ ...state }),
    restore: () => (state = stack.pop() ?? state),
    clip: () => (state.clipped = true),
    setTransform: (args) => (state.transform = args as number[]),
    setLineDash: (args) => (state.dash = args[0] as number[]),
  };
  const target: Record<string, unknown> = { canvas: { width: 800, height: 600 } };
  const ctx = new Proxy(target, {
    get: (_, key: string) => {
      if (key === "canvas") return target.canvas;
      if (key === "createRadialGradient") return () => ({ addColorStop: () => undefined });
      return (...args: unknown[]) => {
        effects[key]?.(args);
        calls.push({ name: key, args, state: { ...state } });
      };
    },
    set: (_, key: string, value: unknown) => {
      state = { ...state, [key]: value };
      return true;
    },
  }) as unknown as Ctx2D;
  return { ctx, calls, named: (name: string) => calls.filter((call) => call.name === name) };
}

const picture = {} as CanvasImageSource;
const pattern = {} as CanvasPattern;
const images: ImageSource = { drawable: () => picture, pattern: () => pattern };

function play(ops: Op[], ratio = 1, source = images) {
  const canvas = recorder();
  playLayer(canvas.ctx, ops, source, ratio);
  return canvas;
}

const square = shapeOf([[0, 0, 10, 0, 10, 10]], true);
const fill: Op = { t: "fill", shape: square, rgb: [1, 2, 3], alpha: 0.5 };
const line: Op = { t: "stroke", shape: square, rgb: [1, 2, 3], alpha: 1, width: 0.5, cap: "round", join: "round" };
const font: FontSpec = { family: "Alegreya Sans", weight: 700, style: "italic", size: 12, tracking: 0, caps: false };
const glyph: Op = { t: "glyph", text: "A", font, x: 30, y: 40, cos: 0, sin: 1, scale: 2, rgb: [0, 0, 0], alpha: 1 };

describe("playLayer", () => {
  it("draws in device pixels", () => {
    // Bug: the map drawn in one corner of a high density canvas.
    expect(play([fill], 2).named("fill")[0].state.transform).toEqual([2, 0, 0, 2, 0, 0]);
  });

  it("erases for an erase op only", () => {
    // Bug: everything after an erase is rubbed out too.
    const fills = play([{ ...fill, erase: true }, fill]).named("fill");
    expect(fills.map((call) => call.state.globalCompositeOperation)).toEqual(["destination-out", "source-over"]);
  });

  it("ends a clip with its own op", () => {
    // Bug: the first wash's rim clip swallows the rest of the sheet.
    const fills = play([{ ...fill, clip: square }, fill]).named("fill");
    expect(fills.map((call) => call.state.clipped)).toEqual([true, false]);
  });

  it("never draws a stroke thinner than .6 device pixels", () => {
    // Bug: hairlines vanish on a small screen, or the floor thickens every line on a dense one.
    expect(play([line], 0.5).named("stroke")[0].state.lineWidth).toBeCloseTo(1.2);
    expect(play([line], 2).named("stroke")[0].state.lineWidth).toBeCloseTo(0.5);
  });

  it("does not leave a dash on the next stroke", () => {
    // Bug: every line after a trail comes out dashed.
    const strokes = play([{ ...line, dash: [3, 2] } as Op, line]).named("stroke");
    expect(strokes.map((call) => call.state.dash)).toEqual([[3, 2], []]);
  });

  it("keeps subpaths apart and closes only closed ones", () => {
    // Bug: a stray line from one building to the next, or a road's two ends joined.
    const two = [
      [0, 0, 1, 1],
      [5, 5, 6, 6],
    ];
    const open = play([{ ...line, shape: shapeOf(two, false) } as Op]);
    expect(open.named("moveTo").map((call) => call.args)).toEqual([
      [0, 0],
      [5, 5],
    ]);
    expect(open.named("lineTo").map((call) => call.args)).toEqual([
      [1, 1],
      [6, 6],
    ]);
    expect(open.named("closePath")).toHaveLength(0);
    expect(play([{ ...line, shape: shapeOf(two, true) } as Op]).named("closePath")).toHaveLength(2);
  });

  it("starts each batched disc apart from the last", () => {
    // Bug: a canopy of discs filled as one polygon threading through their edges.
    const discs: Op = { t: "discs", xyr: Float32Array.of(0, 0, 2, 10, 0, 3), rgb: [0, 0, 0], alpha: 1 };
    const canvas = play([discs]);
    expect(canvas.named("moveTo").map((call) => call.args)).toEqual([
      [2, 0],
      [13, 0],
    ]);
    expect(canvas.named("fill")).toHaveLength(1);
  });

  it("paints outlined discs one over another", () => {
    // Bug: the outlines of trees behind showing through the trees in front.
    const discs: Op = {
      t: "discs",
      xyr: Float32Array.of(0, 0, 2, 1, 0, 2),
      rgb: [0, 0, 0],
      alpha: 1,
      outline: { rgb: [9, 9, 9], alpha: 1, width: 1 },
    };
    const painted = play([discs]).calls.map((call) => call.name);
    expect(painted.filter((name) => name === "fill" || name === "stroke")).toEqual(["fill", "stroke", "fill", "stroke"]);
  });

  it("turns a glyph about its own point, then puts the sheet back", () => {
    // Bug: letters upright or mirrored on a slanting street, and the linework after them rotated with them.
    const canvas = play([glyph, fill], 3);
    const [text] = canvas.named("fillText");
    expect(text.args).toEqual(["A", 0, 0]);
    expect(text.state.transform).toEqual([0, 6, -6, 0, 90, 120]);
    expect(canvas.named("fill")[0].state.transform).toEqual([3, 0, 0, 3, 0, 0]);
  });

  it("asks for the spec's face", () => {
    // Bug: a family with a space left unquoted, so the canvas silently keeps its default font.
    expect(play([glyph]).named("fillText")[0].state.font).toBe('italic 700 12px "Alegreya Sans", Georgia, serif');
  });

  it("erases a halo together with its letter", () => {
    // Bug: a label's halo lifts nothing, so linework runs through the lettering.
    const canvas = play([{ ...glyph, halo: 4, erase: true } as Op, fill]);
    const [halo] = canvas.named("strokeText");
    expect(halo.state.globalCompositeOperation).toBe("destination-out");
    expect(halo.state.lineWidth).toBe(2);
    expect(canvas.named("fill")[0].state.globalCompositeOperation).toBe("source-over");
  });

  it("stretches and tiles pictures over the whole sheet at any ratio", () => {
    // Bug: the ground wash covering a quarter of a high density sheet, or its alpha staying on later ops.
    const canvas = play(
      [
        { t: "image", image: "ground", tile: false, alpha: 0.5 },
        { t: "image", image: "grain", tile: true, alpha: 1 },
        fill,
      ],
      2,
    );
    expect(canvas.named("drawImage")[0].args).toEqual([picture, 0, 0, 400, 300]);
    expect(canvas.named("drawImage")[0].state.globalAlpha).toBe(0.5);
    expect(canvas.named("fillRect")[0].args).toEqual([0, 0, 400, 300]);
    expect(canvas.named("fillRect")[0].state.fillStyle).toBe(pattern);
    expect(canvas.named("fill")[0].state.globalAlpha).toBe(1);
  });

  it("fails on a picture nobody supplied", () => {
    // Bug: a sheet quietly drawn without its fade or its wash.
    const none: ImageSource = { drawable: () => undefined, pattern: () => undefined };
    expect(() => play([{ t: "image", image: "fade", tile: false, alpha: 1 }], 1, none)).toThrow("fade");
  });

  it("carries a gradient past its radius only when it does not fade out", () => {
    // Bug: an edge burn cut off in a square, or every stain repainting the whole sheet.
    const radial = (outer: number): Op => ({
      t: "radial",
      x: 100,
      y: 100,
      r0: 0,
      r1: 10,
      stops: [
        [0, [0, 0, 0], 0.5],
        [1, [0, 0, 0], outer],
      ],
    });
    const rects = play([radial(0), radial(0.3)]).named("fillRect");
    expect(rects.map((call) => call.args)).toEqual([
      [90, 90, 20, 20],
      [0, 0, 800, 600],
    ]);
  });
});
