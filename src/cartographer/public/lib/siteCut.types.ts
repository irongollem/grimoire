/*
 * A square cut out of somewhere else, as plain geometry, for the Cartographer to turn into an editable drawing
 * (#1456 story 17). Whoever cuts says what stands where; the builder (`siteCut.ts`) owns clipping, shapes,
 * materials and doors.
 */

/** Cells of 5 ft. The origin is the square's top-left corner, x east, y south. May lie outside 0..size. */
import type { CellKey } from "@/types/dungeonMap.types";
import type { GridPoint } from "@/types/locationMapRegion.types";

export type CutPoint = [x: number, y: number];

/** Stacked over the base ground in this order. */
export const CUT_SURFACE_ORDER = ["yard", "lane", "water", "street"] as const;
export type CutSurfaceKind = (typeof CUT_SURFACE_ORDER)[number];

export interface CutSurface {
  kind: CutSurfaceKind;
  name: string;
  /** Closed areas, unioned. */
  rings: CutPoint[][];
  /** Thick lines, unioned with the rings. `widths[i]` is the full width in cells at `points[i]`. */
  strokes: { points: CutPoint[]; widths: number[] }[];
}

export type CutMaterial = "timber" | "stone";

export interface CutBuilding {
  /** The town's own id of the house or landmark, for picking it. */
  id: string;
  name: string;
  material: CutMaterial;
  /** The building's parts, unioned into one outline. */
  rings: CutPoint[][];
  /** A point near the wall that faces the street; null for no door. */
  door: CutPoint | null;
  /** A named building of the town, not one of its houses: listed first when rooms are picked. */
  landmark?: true;
  /** Fallen: its broken walls are among `lines`, so it draws no floor, walls or door of its own. */
  ruined?: true;
}

/** A free line of wall (town walls, enclosures): `door` is a closed door, `arch` an open one. */
export interface CutLine {
  material: CutMaterial;
  type: "wall" | "door" | "arch";
  points: CutPoint[];
}

export interface SiteCut {
  /** Whole cells a side, 12 to 80. */
  size: number;
  surfaces: CutSurface[];
  buildings: CutBuilding[];
  lines: CutLine[];
  trees: { at: CutPoint; radius: number; kind: "wood" | "lone" | "orchard" }[];
  props: { kind: "well"; at: CutPoint }[];
  labels: { text: string; at: CutPoint }[];
}

/** The ground of a picked building, as the drawing's found rooms have it: what its room's outline is written from. */
export interface CutRoomShape {
  cells: CellKey[];
  vertices: GridPoint[] | null;
  signature: string | null;
}
