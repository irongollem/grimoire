/*
 * What "keep this map" writes to the place (#1456). The Cartographer's columns (source_map_id, map_layer_*,
 * map_live, plan_size) are deliberately left alone.
 */
import { parseMapScale } from "@/lib/locations/mapScale";
import { SHEET_HEIGHT, SHEET_WIDTH } from "@/mapwright/public/ink";
import { parsePlaceRecipe, storedRecipe, type PlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { View } from "@/mapwright/public/types";
import type { Json } from "@/types/database.generated";
import type { Location, MapPin, MapScale } from "@/types/location.types";

const METRES_PER: Record<MapScale["unit"], number> = { mi: 1609.344, km: 1000 };
/** A pin on the very edge lands a rounding error outside it; that is not a pin that moved off the map. */
const EDGE = 1e-9;

export function carryPins(pins: MapPin[], from: View, to: View): { pins: MapPin[]; clamped: number } {
  let clamped = 0;
  const tall = SHEET_HEIGHT / SHEET_WIDTH;
  const carried = pins.map((pin) => {
    const x = 0.5 + (from.cx - to.cx + (pin.x - 0.5) * from.width) / to.width;
    const y = 0.5 + (from.cy - to.cy + (pin.y - 0.5) * from.width * tall) / (to.width * tall);
    if (x < -EDGE || x > 1 + EDGE || y < -EDGE || y > 1 + EDGE) clamped++;
    return { ...pin, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
  });
  return { pins: carried, clamped };
}

export function scaleFor(view: View, unit: MapScale["unit"]): MapScale {
  return { unit, distance: (0.8 * view.width) / METRES_PER[unit], a: { x: 0.1, y: 0.9 }, b: { x: 0.9, y: 0.9 } };
}

export interface KeepInput {
  row: Pick<Location, "map_url" | "map_pins" | "map_scale" | "map_recipe">;
  newUrl: string;
  recipe: PlaceRecipe;
  newView: View;
  /** The view the place's current picture was drawn with; null when it was not drawn from a recipe. */
  oldView: View | null;
  /** The screen's choice; without one the place keeps the unit it has. */
  unit?: MapScale["unit"];
}

export interface KeepUpdate {
  map_url: string;
  map_motion: null;
  grid_calibration: null;
  map_pins: MapPin[];
  map_scale: MapScale;
  map_recipe: Json;
}

export function keepUpdate(input: KeepInput): { update: KeepUpdate; clamped: number } {
  const { row, newUrl, recipe, newView, oldView } = input;
  const unit = input.unit ?? parseMapScale(row.map_scale)?.unit ?? "mi";
  const { pins, clamped } = oldView ? carryPins(row.map_pins, oldView, newView) : { pins: row.map_pins, clamped: 0 };
  return {
    update: {
      map_url: newUrl,
      map_motion: null,
      grid_calibration: null,
      map_pins: pins,
      map_scale: scaleFor(newView, unit),
      // `keptAt` makes this recipe differ from the stored one even when no slider moved: the database drops a recipe
      // whose picture changes underneath it. An interface has no index signature, so it does not satisfy Json.
      map_recipe: { ...storedRecipe(recipe), keptAt: new Date().toISOString() } as unknown as Json,
    },
    clamped,
  };
}

/** True when keeping would paint over a picture Mapwright did not draw, which the screen confirms first. */
export function replacesForeignPicture(row: Pick<Location, "map_url" | "map_recipe">): boolean {
  return !!row.map_url && parsePlaceRecipe(row.map_recipe) === null;
}
