// The wall tool's kinds. Wall, Grate, Sluice and the outdoor bounds paint an
// edge; Decal dresses an existing wall edge and never creates one.

import type { PackCategory } from "@/cartographer/public/lib/packSchema";
import type { PaintedWallKind } from "@/cartographer/lib/paintOps";
import type { BoundKind, EdgeSegType } from "@/types/dungeonMap.types";

export type WallKind = PaintedWallKind | "decal";

export const WALL_KINDS: ReadonlyArray<{ value: WallKind; label: string }> = [
  { value: "wall", label: "Wall" },
  { value: "grate", label: "Grate" },
  { value: "sluice", label: "Sluice" },
  { value: "decal", label: "Decal" },
];

/** The outdoor bounds (#1465): a second row beside `WALL_KINDS`, writing the same active kind. */
export const BOUND_KIND_OPTIONS: ReadonlyArray<{ value: BoundKind; label: string }> = [
  { value: "fence", label: "Fence" },
  { value: "hedge", label: "Hedge" },
  { value: "cliff", label: "Cliff" },
  { value: "pier", label: "Pier edge" },
];

export const EDGE_KIND_LABEL: Record<EdgeSegType, string> = {
  wall: "Wall",
  doorClosed: "Closed door",
  doorOpen: "Open door",
  grate: "Grate",
  sluice: "Sluice gate",
  fence: "Fence",
  hedge: "Hedge",
  cliff: "Cliff",
  pier: "Pier edge",
};

const BOUND_CATEGORY: Record<BoundKind, PackCategory> = {
  fence: "boundFence",
  hedge: "boundHedge",
  cliff: "boundCliff",
  pier: "boundPier",
};

/** The pack category a painted kind draws its variants from, per edge direction. */
export function wallKindCategory(kind: PaintedWallKind, side: "N" | "W"): PackCategory {
  const horizontal = side === "N";
  if (kind === "grate") return horizontal ? "edgeGrateH" : "edgeGrateV";
  if (kind === "sluice") return horizontal ? "edgeSluiceH" : "edgeSluiceV";
  // A bound has one horizontal strip, turned by the renderer to any direction.
  if (kind !== "wall") return BOUND_CATEGORY[kind];
  return horizontal ? "wallSegmentH" : "wallSegmentV";
}
