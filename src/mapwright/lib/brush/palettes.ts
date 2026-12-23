/*
 * What the DM's brush offers on each kind of map (#1456): the town's and the land's kinds, sizes, colours and
 * limits. The one brush (`useMapBrush`, `strokeEdit`, the bar and the pane) reads everything particular from here.
 */
import { CLIFF_FACE } from "@/mapwright/lib/strokes";
import type { MapUnits } from "@/mapwright/public/ink";
import { LAND_SHEET } from "@/mapwright/public/land";
import { MAX_COORD } from "@/mapwright/public/lockShape";
import type { LandStrokeKind, PaintKind, ScarKind, TownStrokeKind } from "@/mapwright/public/types";

export interface BrushSize {
  /** Metres of radius, like the other three. */
  min: number;
  max: number;
  step: number;
  start: number;
}

export interface BrushKind<K extends PaintKind> {
  value: K;
  label: string;
  /** A text colour class: the pane draws in `currentColor`. */
  colour: string;
  size: BrushSize;
  /** Set for a line, which a tap does not make: the shortest worth keeping, in metres. A shorter one is a slip. */
  shortest?: (radius: number) => number;
  /** Set when the radius is how far ground runs back behind a face this wide (metres), not half a width. */
  face?: number;
  /** A line of help under the brush while this kind is chosen. */
  note?: string;
}

export interface BrushPalette<K extends PaintKind> {
  /** In the order offered. */
  kinds: readonly BrushKind<K>[];
  start: K;
  /** Metres: a point farther out than this, either way, is pulled in to it, or the recipe's parser would drop it. */
  maxCoord: number;
  /** A length on this map in the place's units. */
  lengthText(units: MapUnits, metres: number): string;
  /** What the size slider reads: the painted width, or the depth for a kind with a face. */
  // A method, so a town's or a land's palette still passes where either is taken.
  sizeText(units: MapUnits, kind: K, radius: number): string;
}

export function brushKind<K extends PaintKind>(palette: BrushPalette<K>, value: K): BrushKind<K> {
  // Every kind of a recipe is in its palette (palettes.test.ts).
  return palette.kinds.find((kind) => kind.value === value)!;
}

function palette<K extends PaintKind>(spec: Omit<BrushPalette<K>, "sizeText">): BrushPalette<K> {
  const made: BrushPalette<K> = {
    ...spec,
    sizeText: (units, value, radius) => spec.lengthText(units, radius * (brushKind(made, value).face ? 1 : 2)),
  };
  return made;
}

const FEET_PER_METRE = 3.28084;
const METRES_PER_MILE = 1609.344;

export const TOWN_BRUSH = palette<TownStrokeKind>({
  start: "water",
  maxCoord: MAX_COORD,
  lengthText: (units, metres) =>
    units === "metres" ? `${metres} m` : `${Math.round((metres * FEET_PER_METRE) / 5) * 5} ft`,
  kinds: [
    { value: "water", label: "Lake", colour: "text-sky-700", size: { min: 10, max: 300, step: 10, start: 30 } },
    {
      value: "river",
      label: "River",
      colour: "text-blue-800",
      size: { min: 4, max: 40, step: 2, start: 12 },
      shortest: (radius) => Math.max(40, 4 * radius),
      note: "A river runs downhill, whichever way you draw it.",
    },
    { value: "high", label: "High ground", colour: "text-amber-800", size: { min: 20, max: 300, step: 10, start: 60 } },
    {
      value: "cliff",
      label: "Cliff",
      colour: "text-stone-900",
      size: { min: 20, max: 200, step: 10, start: 40 },
      // The radius is depth, not a width, so it says nothing about how long a cliff must be.
      shortest: () => 40,
      face: CLIFF_FACE,
      note: "High ground lies to the left of the stroke.",
    },
    { value: "forest", label: "Forest", colour: "text-green-800", size: { min: 10, max: 300, step: 10, start: 40 } },
    { value: "clear", label: "Nothing here", colour: "text-rose-700", size: { min: 10, max: 300, step: 10, start: 30 } },
  ],
});

/** A quarter burned or flooded is a mark on the drawing, not ground: both are one size of brush. */
const SCAR_SIZE: BrushSize = { min: 10, max: 300, step: 10, start: 40 };
const SCAR_NOTE = "Ink only: the town does not move. A past year from before any decline hides it.";

/** Everything the brush offers on a town: its ground, then the harms (`scars.ts`). */
export const TOWN_PAINT = palette<TownStrokeKind | ScarKind>({
  start: TOWN_BRUSH.start,
  maxCoord: TOWN_BRUSH.maxCoord,
  lengthText: TOWN_BRUSH.lengthText,
  kinds: [
    ...TOWN_BRUSH.kinds,
    { value: "burned", label: "Burned", colour: "text-orange-700", size: SCAR_SIZE, note: SCAR_NOTE },
    { value: "flooded", label: "Flooded", colour: "text-teal-700", size: SCAR_SIZE, note: SCAR_NOTE },
  ],
});

/*
 * A land is 640 km across on a node every 2 km, so no brush is narrower than 8 km. Every kind covers an area,
 * a range included (its ground climbs along the middle of the stroke, and a dab is one peak).
 */
export const LAND_BRUSH = palette<LandStrokeKind>({
  start: "land",
  // `public/landRecipe.ts` takes points this far out.
  maxCoord: 1.25 * LAND_SHEET.x1,
  lengthText: (units, metres) =>
    units === "metres" ? `${Math.round(metres / 1000)} km` : `${Math.round(metres / METRES_PER_MILE)} mi`,
  kinds: [
    { value: "sea", label: "Sea", colour: "text-sky-700", size: { min: 4_000, max: 60_000, step: 2_000, start: 16_000 } },
    { value: "land", label: "Land", colour: "text-amber-700", size: { min: 4_000, max: 60_000, step: 2_000, start: 16_000 } },
    {
      value: "range",
      label: "Mountains",
      colour: "text-stone-900",
      size: { min: 4_000, max: 40_000, step: 2_000, start: 12_000 },
      note: "The peaks rise along the middle of the stroke.",
    },
    { value: "forest", label: "Forest", colour: "text-green-800", size: { min: 4_000, max: 60_000, step: 2_000, start: 16_000 } },
    { value: "desert", label: "Desert", colour: "text-yellow-600", size: { min: 4_000, max: 80_000, step: 2_000, start: 24_000 } },
    { value: "ice", label: "Ice", colour: "text-cyan-600", size: { min: 4_000, max: 80_000, step: 2_000, start: 24_000 } },
  ],
});
