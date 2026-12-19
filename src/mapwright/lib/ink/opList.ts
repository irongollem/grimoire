/*
 * Building and reading display lists (#1456): the sink the renderer writes to, the `Shape` helpers, and the
 * stand-ins the tests use for a pen and for font measurement.
 */
import { LAYERS } from "@/mapwright/lib/ink/types";
import type { LayerId, Op, OpSink, Pen, PenStroke, Shape, TextMeasurer } from "@/mapwright/lib/ink/types";

export interface OpList extends OpSink {
  layers: Record<LayerId, Op[]>;
}

export function createOpList(): OpList {
  const layers = Object.fromEntries(LAYERS.map((layer) => [layer, [] as Op[]])) as Record<LayerId, Op[]>;
  return {
    layers,
    push: (layer, op) => {
      layers[layer].push(op);
    },
  };
}

/** One `Shape` of many subpaths, each a flat list of x,y pairs. Empty subpaths are left out. */
export function shapeOf(paths: readonly ArrayLike<number>[], closed: boolean): Shape {
  const kept = paths.filter((path) => path.length >= 2);
  const points = new Float32Array(kept.reduce((sum, path) => sum + path.length, 0));
  const starts = new Uint32Array(kept.length);
  let offset = 0;
  kept.forEach((path, i) => {
    starts[i] = offset / 2;
    points.set(path, offset);
    offset += path.length;
  });
  return { points, starts, closed };
}

/** The subpaths of a shape, as views into its points. */
export function subpathsOf(shape: Shape): Float32Array[] {
  return Array.from(shape.starts, (start, i) =>
    shape.points.subarray(2 * start, i + 1 < shape.starts.length ? 2 * shape.starts[i + 1] : shape.points.length),
  );
}

export interface PenCall {
  kind: "line" | "edges" | "tick";
  /** x,y pairs as they were passed. */
  pts: number[];
  closed: boolean;
  stroke: PenStroke;
  skip?: boolean[];
}

export interface SpyPen extends Pen {
  calls: PenCall[];
  /** The layer of each flush, with how many calls had been made by then. */
  flushes: { layer: LayerId; after: number }[];
}

export function spyPen(): SpyPen {
  const calls: PenCall[] = [];
  const flushes: SpyPen["flushes"] = [];
  return {
    calls,
    flushes,
    line: (pts, closed, stroke) => {
      calls.push({ kind: "line", pts: Array.from(pts), closed, stroke });
    },
    edges: (pts, closed, stroke, skip) => {
      calls.push({ kind: "edges", pts: Array.from(pts), closed, stroke, skip: skip && [...skip] });
    },
    tick: (x0, y0, x1, y1, stroke) => {
      calls.push({ kind: "tick", pts: [x0, y0, x1, y1], closed: false, stroke });
    },
    flush: (_sink, layer) => {
      flushes.push({ layer, after: calls.length });
    },
  };
}

/** Every character half an em wide. Tracking is the caller's to add, as with a canvas. */
export const fakeMeasurer: TextMeasurer = {
  width: (text, font) => text.length * font.size * 0.5,
};
