/*
 * A window on an ancestor's map (#1456, decision 7): a child of a land, or a district of a town, stores only where
 * it looks, `{ maker: "window", window }`, in the ancestor's metres. No recipe, no picture and no pins of its own:
 * all three are the ancestor's. Which ancestor is not stored either, it is the nearest one with a rolled map, and
 * the database clears the window when the place is moved.
 */
import { fractionOfPoint, metresOfPin } from "@/mapwright/lib/place/pins";
import { SHEET_HEIGHT, SHEET_WIDTH } from "@/mapwright/public/ink";
import { generatorFor, parseMapRecipe, type LandMapRecipe, type MapRecipe } from "@/mapwright/public/placeRecipe";
import type { View } from "@/mapwright/public/types";
import { parseWindow } from "@/mapwright/public/windowRecipe";
import { LOCATION_TYPE_LABELS, type Location, type LocationType, type MapPin, type MapScale } from "@/types/location.types";

const TALL = SHEET_HEIGHT / SHEET_WIDTH;
/** Under this a fraction is where it was: the way through metres does not come back exact. */
const SAME = 1e-9;

/** The widest a region opens: the width at which hamlets, tracks and fields are at full ink (frame 08). */
const REGION_WIDTH = 169_000;
/** The share of the ancestor's sheet a new window takes. */
const SHARE = { district: 0.3, other: 0.4 };
/** The narrowest window, by maker: closer than this there is nothing more to see. */
export const MIN_WINDOW_WIDTH = { town: 120, land: 10_000 } as const;

export type WindowCandidate = Pick<Location, "id" | "parent_id" | "location_type" | "map_recipe">;

export interface WindowHost<P> {
  id: string;
  place: P;
  recipe: MapRecipe;
  /** The view the ancestor's picture was kept with: the sheet a window lies on. */
  view: View;
}

/** The nearest ancestor with a rolled and kept map, or null when there is none. */
function rolledAbove<P extends WindowCandidate>(place: WindowCandidate, byId: ReadonlyMap<string, P>): { place: P; recipe: MapRecipe } | null {
  const seen = new Set([place.id]);
  let next = place.parent_id;
  while (next !== null && !seen.has(next)) {
    seen.add(next);
    const above = byId.get(next);
    if (!above) return null;
    const recipe = parseMapRecipe(above.map_recipe);
    if (recipe) return { place: above, recipe };
    next = above.parent_id;
  }
  return null;
}

/**
 * The ancestor a place can be a window on: the nearest one with a rolled map, when the same maker draws both. A
 * land's settlement is a handoff to the town maker, not a window.
 */
export function windowHost<P extends WindowCandidate>(place: WindowCandidate, byId: ReadonlyMap<string, P>): WindowHost<P> | null {
  const found = rolledAbove(place, byId);
  const view = found?.recipe.keptView;
  return found && view && found.recipe.maker === generatorFor(place.location_type) ? { id: found.place.id, place: found.place, recipe: found.recipe, view } : null;
}

/** The land a town takes its handoff from (decision 12): the nearest rolled map above it, when that is a land. */
export function landAbove<P extends WindowCandidate>(
  place: WindowCandidate,
  byId: ReadonlyMap<string, P>,
): (WindowHost<P> & { recipe: LandMapRecipe }) | null {
  const found = rolledAbove(place, byId);
  if (found?.recipe.maker !== "land" || !found.recipe.keptView || generatorFor(place.location_type) !== "town") return null;
  return { id: found.place.id, place: found.place, recipe: found.recipe, view: found.recipe.keptView };
}

/** Held on the ancestor's sheet: never wider than it, never past its edge. */
export function fitWindow(window: View, sheet: View): View {
  const width = Math.min(window.width, sheet.width);
  const reach = (sheet.width - width) / 2;
  const hold = (v: number, mid: number, by: number) => Math.min(mid + by, Math.max(mid - by, v));
  return { cx: hold(window.cx, sheet.cx, reach), cy: hold(window.cy, sheet.cy, reach * TALL), width };
}

/** Where a new window opens: on the place's own pin, else mid-sheet. */
export function defaultWindow(sheet: View, type: Location["location_type"], pin: Pick<MapPin, "x" | "y"> | null): View {
  const [cx, cy] = pin ? metresOfPin(pin, sheet) : [sheet.cx, sheet.cy];
  const width = type === "district" ? sheet.width * SHARE.district : Math.min(sheet.width * SHARE.other, REGION_WIDTH);
  return fitWindow({ cx, cy, width }, sheet);
}

const onSheet = (at: { x: number; y: number }) => at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1;

function intoWindow(pin: MapPin, sheet: View, window: View) {
  return fractionOfPoint(metresOfPin(pin, sheet), window);
}

/** The ancestor's pins that fall inside the window, as fractions of the window. The place's own pin is left off. */
export function windowPins(pins: readonly MapPin[], sheet: View, window: View, selfId: string): MapPin[] {
  return pins.flatMap((pin) => {
    if (pin.child_location_id === selfId) return [];
    const at = intoWindow(pin, sheet, window);
    return onSheet(at) ? [{ ...pin, ...at }] : [];
  });
}

/**
 * The ancestor's pins after the window's were edited to `next`: what lies outside the window stays, what was taken
 * off goes, and a pin nobody moved keeps its stored spot to the last digit.
 */
export function hostPins(pins: readonly MapPin[], next: readonly MapPin[], sheet: View, window: View, selfId: string): MapPin[] {
  const shown = new Set(windowPins(pins, sheet, window, selfId).map((p) => p.child_location_id));
  const wanted = new Map(next.map((p) => [p.child_location_id, p]));
  const out = pins.filter((p) => !shown.has(p.child_location_id) && !wanted.has(p.child_location_id));
  for (const [id, pin] of wanted) {
    const held = pins.find((p) => p.child_location_id === id);
    const was = held && intoWindow(held, sheet, window);
    if (held && was && Math.abs(was.x - pin.x) < SAME && Math.abs(was.y - pin.y) < SAME) out.push(held);
    else out.push({ ...pin, ...fractionOfPoint(metresOfPin(pin, window), sheet) });
  }
  return out;
}

const METRES_PER = { mi: 1609.344, km: 1000 };

/** A window's scale is known from its width, so it is never typed and never stored. */
export function windowScale(window: View, unit: MapScale["unit"]): MapScale {
  return { unit, distance: window.width / METRES_PER[unit], a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 } };
}

export { parseWindow };
export type { WindowRecipe } from "@/mapwright/public/windowRecipe";

/** The window's box on the ancestor's picture, in fractions of it. */
export function windowFrame(window: View, sheet: View): { left: number; top: number; width: number; height: number } {
  const corner = fractionOfPoint([window.cx - window.width / 2, window.cy - (window.width * TALL) / 2], sheet);
  const share = window.width / sheet.width;
  return { left: corner.x, top: corner.y, width: share, height: share };
}

/** The ground under a point of the ancestor's picture. */
export function windowPointAt(at: { x: number; y: number }, sheet: View): [number, number] {
  return metresOfPin(at, sheet);
}

/** What a window's title plate says under its name: its own kind, and what it is a part of ("District of Ashby"). */
export function windowSentence(type: LocationType, host: string): string {
  return `${LOCATION_TYPE_LABELS[type]} of ${host}`;
}
