/*
 * What every standing house shares (#1456): the spec of a house, its frame (the front wall, the side run, the roof,
 * the tower and the chimney) and the windows a night lights. The human house is drawn in `standing.ts`; the
 * builders' cultures are `cultureStanding.ts`. All sizes are sheet units; nothing here reads the model.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import type { HandSpec } from "@/mapwright/lib/ink/hands";
import type { MoodSpec } from "@/mapwright/lib/ink/moods";
import type { Box, Brush, Furniture, Pen, PenStroke, Pigment, Weight } from "@/mapwright/lib/ink/types";
import type { Culture } from "@/mapwright/public/ink";
import type { Point, Seed } from "@/mapwright/public/types";

const LIT = stage("ink.monk.lit");

export interface Kit {
  pen: Pen;
  brush: Brush;
  furniture: Furniture;
  hand: HandSpec;
  mood: MoodSpec;
  seed: Seed;
  /** A lit window, as a rectangle in sheet units: the caller draws it over the walls it stands on. */
  lit(x0: number, y0: number, x1: number, y1: number, key: number): void;
}

export interface Standing {
  id: string;
  kind: "house" | "landmark" | "tower" | "gatehouse" | "tree";
  /** Sheet units of the foot: what the painter's order sorts by. */
  x: number;
  y: number;
  /** In metres: where the model puts it. */
  at: Point;
  box: Box;
  /** Subpaths (x,y pairs) of the silhouette, wound alike, lifted off the ink before it is drawn. */
  erase: number[][];
  draw(kit: Kit): void;
}

export type HouseKind = "house" | "farm" | "hall" | "church" | "keep" | "mill";

export interface HouseSpec {
  kind: HouseKind;
  /** The foot, in sheet units. */
  x: number;
  y: number;
  size: number;
  /** Which way the side run goes: east or west. */
  side: 1 | -1;
  key: number;
  /** 0..1, the roof's tone. */
  tone: number;
  roof: Pigment;
  /** -1..1 across the front wall. */
  door: number;
  chimney: boolean;
  /** Seen among a whole town's roofs: firmer ink and stronger colour, so it reads dark at a distance. */
  heavy: boolean;
  /** The builders' culture: the shape a house, farm or hall is drawn in. Great buildings stay as they are. */
  culture: Culture;
  /** No window of this house is lit: it has fallen, or its town is thinning. */
  dark?: boolean;
}

/** Front width, wall height, roof height and side run, each a fraction of the size. */
export const DIMS: Record<HouseKind, { fw: number; wh: number; rh: number; run: number }> = {
  house: { fw: 0.52, wh: 0.36, rh: 0.36, run: 0.58 },
  farm: { fw: 0.68, wh: 0.32, rh: 0.34, run: 0.62 },
  hall: { fw: 0.6, wh: 0.36, rh: 0.34, run: 0.95 },
  church: { fw: 0.52, wh: 0.5, rh: 0.36, run: 0.95 },
  keep: { fw: 0.52, wh: 0.66, rh: 0.08, run: 0.4 },
  mill: { fw: 0.52, wh: 0.4, rh: 0.36, run: 0.5 },
};

export const flat = (points: readonly Point[]): number[] => points.flatMap(([x, y]) => [x, y]);

export function strokeOf(weight: Weight, key: number, extra: number, more: Partial<PenStroke> = {}): PenStroke {
  return { id: "standing", weight, key: key ^ extra, ...more };
}

export function boxOf(paths: readonly (readonly number[])[]): Box {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const path of paths) {
    for (let i = 0; i + 1 < path.length; i += 2) {
      box.x0 = Math.min(box.x0, path[i]);
      box.x1 = Math.max(box.x1, path[i]);
      box.y0 = Math.min(box.y0, path[i + 1]);
      box.y1 = Math.max(box.y1, path[i + 1]);
    }
  }
  return box;
}

export interface Frame {
  at(lx: number, ly: number): Point;
  fw: number;
  wh: number;
  rh: number;
  dx: number;
  dy: number;
  /** Front wall with its gable, round from the bottom left. */
  front: Point[];
  side: Point[];
  roof: Point[];
  ridge: [Point, Point];
  /** The tower of a church, its spire and the point the cross ends at; empty otherwise. */
  tower: Point[];
  chimney: Point[];
  /** The silhouette of the house: what is lifted off the ink before it is drawn. */
  hull: Point[];
}

/** Local frame: x across the front wall and then along the side run, y up is negative; mirrored by `side`. */
export function frameOf(spec: HouseSpec): Frame {
  const dims = DIMS[spec.kind];
  const { size } = spec;
  const fw = size * dims.fw;
  const wh = size * dims.wh;
  const rh = size * dims.rh;
  const dx = size * dims.run;
  const dy = -0.2 * size;
  const at = (lx: number, ly: number): Point => [spec.x + spec.side * lx, spec.y + ly];
  const a = at(-fw / 2, 0);
  const b = at(fw / 2, 0);
  const c = at(fw / 2, -wh);
  const d = at(-fw / 2, -wh);
  const p = at(0, -wh - rh);
  const s0b = at(fw / 2 + dx, dy);
  const s1b = at(fw / 2 + dx, -wh + dy);
  const pb = at(dx, -wh - rh + dy);

  let tower: Point[] = [];
  if (spec.kind === "church") {
    const tx = -fw * 0.5;
    const tw = fw * 0.5;
    const th = wh + rh * 1.5;
    tower = [
      at(tx - tw / 2, 0),
      at(tx + tw / 2, 0),
      at(tx + tw / 2, -th),
      at(tx + tw * 0.62, -th),
      at(tx, -th - rh * 1.5),
      at(tx - tw * 0.62, -th),
      at(tx - tw / 2, -th),
    ];
  }
  let chimney: Point[] = [];
  if (spec.chimney && spec.kind !== "keep") {
    const cw = size * 0.05;
    const ly = -wh - rh + 0.35 * dy;
    const lx = 0.35 * dx - cw;
    const rise = size * 0.16;
    chimney = [at(lx, ly + size * 0.04), at(lx + 2 * cw, ly + size * 0.04), at(lx + 2 * cw, ly - rise), at(lx, ly - rise)];
  }
  return {
    at,
    fw,
    wh,
    rh,
    dx,
    dy,
    front: [a, b, c, p, d],
    side: [b, s0b, s1b, c],
    roof: [c, p, pb, s1b],
    ridge: [p, pb],
    tower,
    chimney,
    hull: [a, b, s0b, s1b, pb, p, d],
  };
}

export function silhouette(frame: Frame): number[][] {
  return [flat(frame.hull), ...(frame.tower.length ? [flat(frame.tower)] : []), ...(frame.chimney.length ? [flat(frame.chimney)] : [])];
}

/** Box of a house, with its spire or chimney. */
export function houseBox(spec: HouseSpec): Box {
  const frame = frameOf(spec);
  const box = boxOf(silhouette(frame));
  if (spec.kind === "church") box.y0 -= spec.size * DIMS.church.rh * 0.7;
  if (spec.kind === "mill") {
    if (spec.side > 0) box.x0 -= spec.size * 0.24;
    else box.x1 += spec.size * 0.24;
  }
  return box;
}


/** Twelfths of a turn, clockwise on screen from east. */
const H = 0.8660254037844386;
export const direction12: readonly Point[] = [
  [1, 0],
  [H, 0.5],
  [0.5, H],
  [0, 1],
  [-0.5, H],
  [-H, 0.5],
  [-1, 0],
  [-H, -0.5],
  [-0.5, -H],
  [0, -1],
  [0.5, -H],
  [H, -0.5],
];

/**
 * A window with a light behind it, on the front wall and on the side run; a share of houses by their place, so
 * the same houses are lit whatever is drawn before them, and a church only down its nave.
 */
export function litWindows(kit: Kit, spec: HouseSpec, frame: Pick<Frame, "at" | "fw" | "wh" | "dx" | "dy">): void {
  if (spec.dark || kit.mood.lit.windows <= 0 || rand01(kit.seed, LIT, spec.key, 0) >= kit.mood.lit.windows) return;
  const { fw, wh, dx, dy } = frame;
  const half = (cx: number, cy: number, w: number, h: number): [number, number, number, number] => [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
  const w = Math.max(1.1, fw * 0.13) * kit.mood.lit.size;
  const h = Math.max(1.3, wh * 0.26) * kit.mood.lit.size;
  if (spec.kind !== "church") {
    const doorX = spec.door * fw * 0.2;
    const [cx, cy] = frame.at(-doorX - Math.sign(doorX || 1) * fw * 0.12, -wh * 0.6);
    kit.lit(...half(cx, cy, w, h), spec.key);
  }
  if (spec.size >= 14 || spec.kind === "church") {
    const [sx, sy] = frame.at(fw / 2 + dx * 0.45, dy * 0.45 - wh * 0.55);
    kit.lit(...half(sx, sy, w * 0.9, h), spec.key + 1);
  }
}
