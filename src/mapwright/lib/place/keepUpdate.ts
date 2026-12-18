/*
 * What "keep this map" writes to the place (#1456). The Cartographer's columns (source_map_id, map_layer_*,
 * map_live, plan_size) are deliberately left alone.
 */
import { parseMapScale } from "@/lib/locations/mapScale";
import type { MadePlace } from "@/mapwright/lib/place/madePlace";
import { fractionOfPoint, keptPins, type ChildPlace } from "@/mapwright/lib/place/pins";
import { SHEET_HEIGHT, SHEET_WIDTH } from "@/mapwright/public/ink";
import { parseMapRecipe, recipePins, stampRecipe, type MapRecipe } from "@/mapwright/public/placeRecipe";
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
  recipe: MapRecipe;
  newView: View;
  /** The view the place's current picture was drawn with; null when it was not drawn from a recipe. */
  oldView: View | null;
  /** The place's children, and those of them the DM took off the map. */
  places?: readonly ChildPlace[];
  removed?: ReadonlySet<string>;
  /** The places players may see, so that a new pin of one is shown to them. */
  revealed?: ReadonlySet<string>;
  /** The places made on this screen (`placesToMake`), which are written with this map. */
  made?: readonly MadePlace[];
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

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** A made house has no recipe pin to be placed by, so its pin is set where it was tapped, hidden from players. */
function housePins(made: readonly MadePlace[], view: View): { pins: MapPin[]; clamped: number } {
  let clamped = 0;
  const pins = made
    .filter((place) => place.target.kind === "house")
    .map((place) => {
      const at = fractionOfPoint(place.target.at, view);
      if (at.x < -EDGE || at.x > 1 + EDGE || at.y < -EDGE || at.y > 1 + EDGE) clamped++;
      return {
        child_location_id: place.id,
        child_name: place.name,
        child_type: place.location_type,
        child_image_url: null,
        x: clamp01(at.x),
        y: clamp01(at.y),
        visible_to_players: false,
      };
    });
  return { pins, clamped };
}

export function keepUpdate(input: KeepInput): { update: KeepUpdate; clamped: number } {
  const { row, newUrl, recipe, newView, oldView } = input;
  const unit = input.unit ?? parseMapScale(row.map_scale)?.unit ?? "mi";
  // A pin the recipe holds is set from the recipe, so only the others are carried (and counted) across.
  const made = input.made ?? [];
  const own = new Set(recipePins(recipe).map((pin) => pin.locationId));
  // One the row already pins is carried like any other, with whatever the DM has set on it.
  const pinned = new Set(row.map_pins.map((pin) => pin.child_location_id));
  const houses = housePins(made.filter((place) => !pinned.has(place.id)), newView);
  const others = row.map_pins.filter((pin) => !own.has(pin.child_location_id));
  const carried = oldView ? carryPins(others, oldView, newView) : { pins: others, clamped: 0 };
  const moved = new Map(carried.pins.map((pin) => [pin.child_location_id, pin]));
  const placed = keptPins({
    carried: row.map_pins.map((pin) => moved.get(pin.child_location_id) ?? pin),
    recipePins: recipePins(recipe),
    removed: input.removed ?? new Set(),
    places: [...(input.places ?? []), ...made.map((place) => ({ ...place, image_url: null }))],
    revealed: input.revealed ?? new Set(),
    view: newView,
  });
  return {
    update: {
      map_url: newUrl,
      map_motion: null,
      grid_calibration: null,
      map_pins: [...placed.pins, ...houses.pins],
      map_scale: scaleFor(newView, unit),
      // An interface has no index signature, so it does not satisfy Json on its own.
      map_recipe: stampRecipe(recipe, newUrl, newView) as unknown as Json,
    },
    clamped: carried.clamped + placed.clamped + houses.clamped,
  };
}

/** True when keeping would paint over a picture Mapwright did not draw, which the screen confirms first. */
export function replacesForeignPicture(row: Pick<Location, "map_url" | "map_recipe">): boolean {
  return !!row.map_url && parseMapRecipe(row.map_recipe) === null;
}
