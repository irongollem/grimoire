/*
 * What a caller chooses about the drawing of a town (#1456, story 4). A hand and a paint change the drawing and
 * never the map; neither reaches the generator.
 */
export const HANDS = ["surveyor", "quill", "monk"] as const;
export type Hand = (typeof HANDS)[number];

export const PAINTS = ["watercolour", "flat", "ink"] as const;
export type Paint = (typeof PAINTS)[number];

export type MapUnits = "feet" | "metres";

export interface InkPin {
  id: string;
  x: number;
  y: number;
  label: string;
  state: "linked" | "free" | "hot";
}

export interface InkOptions {
  hand: Hand;
  paint: Paint;
  units: MapUnits;
  labels: boolean;
  furniture: boolean;
  pins: InkPin[];
  title: { name?: string; dateLine?: string };
}

/** The sheet in sheet units; a device pixel is a unit times the pixel ratio. */
export const SHEET_WIDTH = 1600;
export const SHEET_HEIGHT = 1131;
