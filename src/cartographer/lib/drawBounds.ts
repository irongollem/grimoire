// Fences, hedges, cliff edges and pier sides (#1465). One painter for every bound, on a grid line or off it: a painted
// strip bent along the line (`wallRibbon.ts`), so there is one look at any angle and none of them reads as a diagram.
// drawMap.ts says when each kind is painted and which of them cast a shadow.

import { BOUND_BANDS, type BoundCategory } from "@/cartographer/public/lib/packSchema";
import type { TilePackRuntime } from "@/cartographer/lib/packLoader";
import type { Frame, Target } from "@/cartographer/public/lib/drawFrame";
import type { BoundKind, DungeonMapLayers, WallEdge } from "@/types/dungeonMap.types";
import { inWindow, toDevice } from "@/cartographer/lib/drawAngledWalls";
import { isDrawn, isLatticeKey, ownedWall, wallSegment } from "@/cartographer/lib/wallGraph";
import { cachedWallGeometry, type WallLine } from "@/cartographer/lib/wallGeometry";
import { paintRibbonPath, ribbonStrip, wallTone, WALL_BAND, type RibbonStrip } from "@/cartographer/lib/wallRibbon";

const BOUND_CATEGORY: Record<BoundKind, BoundCategory> = {
  fence: "boundFence",
  hedge: "boundHedge",
  cliff: "boundCliff",
  pier: "boundPier",
};

/** A pack with no art for a kind draws its wall strip instead: whole for what is massive, halved for what is slight. */
const STAND_IN_SCALE: Record<BoundKind, number> = { fence: 0.5, hedge: 1, cliff: 1, pier: 0.5 };

/** The kinds with a side (the drop, the water), which their art has to face. The others look the same both ways. */
const SIDED: ReadonlySet<BoundKind> = new Set<BoundKind>(["cliff", "pier"]);

/** The strip a bound is painted with: the pack's own art for the kind, else its wall art, else none. */
export function boundStrip(r: TilePackRuntime, kind: BoundKind, variant: number): RibbonStrip | null {
  const category = BOUND_CATEGORY[kind];
  const count = r.variantCount(category);
  if (count > 0) {
    const art = r.getTile(category, variant % count);
    if (!art.isPlaceholder) return { source: art.source, base: r.manifest.base_tile_size, band: BOUND_BANDS[category] };
  }
  const wall = ribbonStrip(r, variant);
  return wall && { ...wall, scale: STAND_IN_SCALE[kind] };
}

interface BoundLine {
  path: readonly (readonly [number, number])[];
  /** Cells of texture behind the first point, so a run of pieces carries one strip along without a seam. */
  start: number;
  capStart: boolean;
  capEnd: boolean;
}

/** Whether the grid edge beside (x,y) holds the same bound facing the same way: the run goes on, so nothing is capped. */
function runsOn(layers: DungeonMapLayers, x: number, y: number, side: "N" | "W", wall: WallEdge): boolean {
  const next = ownedWall(layers, x, y, side);
  return isDrawn(next) && next.type === wall.type && next.flip === wall.flip;
}

/** A bound on a grid line, travelling a to b, or b to a when flipped. */
function gridLine(layers: DungeonMapLayers, key: string, wall: WallEdge): BoundLine {
  const { a, b } = wallSegment(key, wall);
  const horizontal = a[1] === b[1];
  const [x, y] = a;
  const side = horizontal ? "N" : "W";
  const before = runsOn(layers, horizontal ? x - 1 : x, horizontal ? y : y - 1, side, wall);
  const after = runsOn(layers, horizontal ? x + 1 : x, horizontal ? y : y + 1, side, wall);
  // A strip is one cell long, so every edge of a run starts it afresh and they meet without a seam.
  if (wall.flip) return { path: [b, a], start: 0, capStart: !after, capEnd: !before };
  return { path: [a, b], start: 0, capStart: !before, capEnd: !after };
}

const samePoint = (p: readonly [number, number], q: readonly [number, number]): boolean =>
  Math.abs(p[0] - q[0]) < 1e-5 && Math.abs(p[1] - q[1]) < 1e-5;

/** An angled or curved bound. */
function angledLine(line: WallLine, wall: WallEdge & { type: BoundKind }): BoundLine {
  // `path` runs the way its chain of smooth nodes does, which may be b to a; a side is told from a to b.
  const reversed = SIDED.has(wall.type) && !samePoint(line.path[0], wall.a) !== (wall.flip === true);
  if (!reversed) return { path: line.path, start: line.offset, capStart: line.capStart, capEnd: line.capEnd };
  const length = line.path.reduce((sum, p, i) => (i === 0 ? 0 : sum + Math.hypot(p[0] - line.path[i - 1][0], p[1] - line.path[i - 1][1])), 0);
  return { path: [...line.path].reverse(), start: -(line.offset + length), capStart: line.capEnd, capEnd: line.capStart };
}

/** The drawn bounds of `kinds` in the draw window. */
export function paintBounds(f: Frame, t: Target, kinds: readonly BoundKind[]): void {
  const { tilePx, layers } = f;
  const wanted = (wall: WallEdge): wall is WallEdge & { type: BoundKind } => (kinds as readonly string[]).includes(wall.type);
  const bounds = Object.entries(layers.walls)
    .filter((entry): entry is [string, WallEdge & { type: BoundKind }] => isDrawn(entry[1]) && wanted(entry[1]))
    // jsonb keeps no key order, and overlapping strips must stack the same way every time.
    .sort(([p], [q]) => (p < q ? -1 : 1));
  if (bounds.length === 0) return;
  const geometry = cachedWallGeometry(layers.walls);
  for (const [key, wall] of bounds) {
    const angled = isLatticeKey(key) ? undefined : geometry.lines.get(key);
    // An angled wall of no length has no line.
    if (!isLatticeKey(key) && !angled) continue;
    const line = angled ? angledLine(angled, wall) : gridLine(layers, key, wall);
    if (!inWindow(f, line.path)) continue;
    const r = f.runtime(wall.pack_id);
    paintRibbonPath(t.ctx, toDevice(f, t, line.path), r ? boundStrip(r, wall.type, wall.variant) : null, tilePx, wallTone(r), {
      startPx: line.start * tilePx,
      capStart: line.capStart,
      capEnd: line.capEnd,
      width: tilePx * (WALL_BAND.above + WALL_BAND.below) * STAND_IN_SCALE[wall.type],
    });
  }
}
