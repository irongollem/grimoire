/*
 * The land scene's seams (#1456, story 10). `LandSceneInput` is what a caller hands `buildLandScene`; `LandDraw` is
 * what every part of the drawing is handed (the base layers here, the stamps, settlements, roads and lettering of
 * the next round beside them), so each part reads the same sheet, hand, mood and pen.
 */
import type { FortSpot } from "@/mapwright/lib/ink/land/landSettlements";
import type { FontSet } from "@/mapwright/lib/ink/fonts";
import type { HandSpec } from "@/mapwright/lib/ink/hands";
import type { LandHarm } from "@/mapwright/lib/ink/land/landHarm";
import type { MoodSpec } from "@/mapwright/lib/ink/moods";
import type { PaintSpec } from "@/mapwright/lib/ink/paints";
import type { Box, Brush, OpSink, Pen, PlacedLabel, Quality, Sheet, TextMeasurer } from "@/mapwright/lib/ink/types";
import type { LandInkOptions } from "@/mapwright/public/ink";
import type { RealmEra } from "@/mapwright/lib/land/eras";
import type { LandDetail, LandGrid, LandModel } from "@/mapwright/public/land";
import type { Point, Seed, View } from "@/mapwright/public/types";

/**
 * What a region window holds beyond the base land (G2's `landDetail(...)`): its `grid` is read when it covers the
 * view, and the coast and soundings are then cut from it; the hamlets, tracks and fields, where the caller has them,
 * are drawn. Without it, or when it does not cover, the model's own grid.
 */
export type LandSceneDetail = { grid: LandGrid } & Partial<Pick<LandDetail, "hamlets" | "tracks" | "fields">>;

export interface LandSceneInput {
  model: LandModel;
  detail?: LandSceneDetail;
  /** The year, 0..1: what exists of the history. The model never reads it. */
  growth: number;
  view: View;
  size: { width: number; height: number };
  seed: Seed;
  options: LandInkOptions;
  measure: TextMeasurer;
  /** Leaves out what the caller already holds as pixels: the base (ground and wash) or the ink. */
  parts?: { base: boolean; ink: boolean };
  /**
   * False writes no name and cuts no halo for one. The names are still laid out, so the border forts and the
   * hatch's gaps stand where they do on the lettered sheet.
   */
  lettered?: boolean;
  quality?: Quality;
}

/** Everything one part of the drawing needs. `model` is never written to. */
export interface LandDraw {
  model: LandModel;
  /** The fields being drawn from: the model's grid or the view's finer window. */
  grid: LandGrid;
  /** The coast and soundings at that grid's lod. */
  coast: Point[][];
  shoals: Point[][][];
  growth: number;
  /** Who holds what at that year: read a realm through this, never through `model.grid.realm`. */
  era: RealmEra;
  /** The region's hamlets, tracks and fields, when the caller made them. */
  detail?: LandSceneDetail;
  view: View;
  sheet: Sheet;
  hand: HandSpec;
  mood: MoodSpec;
  paint: PaintSpec;
  options: LandInkOptions;
  /** What fire or flood has done to the land; absent for any other cause, and every part then draws as it always did. */
  harm?: LandHarm;
  fonts: FontSet;
  measure: TextMeasurer;
  pen: Pen;
  brush: Brush;
  quality?: Quality;
}

/** A part of the drawing that lays ops on the sink. */
export type LandPart = (draw: LandDraw, sink: OpSink) => void;

/** Lettering returns what it placed, and may be told what to keep clear of. */
export type LandLabelPart = (
  draw: LandDraw,
  obstacles: readonly Box[],
) => { placed: PlacedLabel[]; dropped: string[]; forts: FortSpot[] };

/** Whether the year drawn has other holders than today's: the borders and realm names are then drawn clearer, to follow the story. */
export const looksBack = (draw: LandDraw): boolean => draw.era.realm !== draw.model.grid.realm;
