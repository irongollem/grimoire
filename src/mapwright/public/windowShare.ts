/*
 * The players' picture of a shared window (#1456, decision 7). Players never get a recipe, so a DM device draws the
 * window with no child place's name on it, uploads it, and stamps the window's recipe with what it was drawn from.
 */
import { parseMapScale } from "@/lib/locations/mapScale";
import { namesBeneath } from "@/lib/locations/tree";
import { scaleUnit, screenUnits } from "@/mapwright/lib/place/units";
import { nameKey, nameKeys, parsePrinted } from "@/mapwright/public/nameKey";
import { pictureName } from "@/mapwright/public/placeRecipe";
import type { View } from "@/mapwright/public/types";
import { parseWindow, windowScale, type WindowHost } from "@/mapwright/public/window";
import type { WindowDrawing } from "@/mapwright/public/windowPicture";
import type { PublishedWindow } from "@/mapwright/public/windowRecipe";
import { LOCATION_TYPE_LABELS, type Location, type MapScale } from "@/types/location.types";

export type { PublishedWindow };

/** What a publication would be drawn from and stamped with; the upload adds `url` and `printed`. */
export interface WantedPublication {
  drawing: WindowDrawing;
  stamp: { host: string; window: View; name: string; sentence: string; scale: MapScale };
}

const isFilled = (v: unknown): v is string => typeof v === "string" && v !== "";
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((item) => typeof item === "string");

/** A window recipe's `shared`, or null when there is none or any field of it is not what was written. */
export function parseShared(recipeRaw: unknown): PublishedWindow | null {
  if (!parseWindow(recipeRaw)) return null;
  const { shared } = recipeRaw as { shared?: unknown };
  if (typeof shared !== "object" || shared === null) return null;
  const { url, host, window, name, sentence, scale, printed } = shared as Record<string, unknown>;
  const view = parseWindow({ maker: "window", window });
  const measured = parseMapScale(scale);
  if (!isFilled(url) || !isFilled(host) || !view || typeof name !== "string" || typeof sentence !== "string" || !measured) return null;
  // A dropped entry could be the very name that makes the picture stale, so a bad one spoils the list.
  if (!isStrings(printed)) return null;
  return { url, host, window: view, name, sentence, scale: measured, printed: parsePrinted(printed) ?? [] };
}

/** Null when the place is no window, or the ancestor has no picture to stamp against. */
export function wantedPublication(
  place: Pick<Location, "id" | "name" | "location_type" | "map_recipe" | "map_scale">,
  host: WindowHost<Pick<Location, "name" | "map_url" | "map_scale">>,
  places: readonly Pick<Location, "id" | "parent_id" | "name">[],
): WantedPublication | null {
  const window = parseWindow(place.map_recipe);
  if (!window || !host.place.map_url) return null;
  const unit = parseMapScale(place.map_scale)?.unit ?? scaleUnit(screenUnits(host.place.map_scale));
  const name = place.name;
  // Never "District of Ashby": players may not know the ancestor.
  const sentence = LOCATION_TYPE_LABELS[place.location_type];
  return {
    drawing: {
      recipe: host.recipe,
      window,
      name,
      sentence,
      units: unit === "km" ? "metres" : "feet",
      // The ancestor's own name (a DM may have given a street it), and every place under it, shown or not: a pin
      // carries the name of one the party knows.
      unlettered: [...namesBeneath(places, host.id), host.place.name].sort(),
    },
    stamp: { host: pictureName(host.place.map_url), window, name, sentence, scale: windowScale(window, unit) },
  };
}

/**
 * Whether the published picture still stands. The list of hidden names is not compared, only what the picture letters
 * against it: a new place elsewhere must not upload the same picture again.
 */
export function isCurrent(published: PublishedWindow, { drawing, stamp }: WantedPublication): boolean {
  const { window } = published;
  if (published.host !== stamp.host || published.name !== stamp.name || published.sentence !== stamp.sentence) return false;
  if (window.cx !== stamp.window.cx || window.cy !== stamp.window.cy || window.width !== stamp.window.width) return false;
  if (published.scale.unit !== stamp.scale.unit) return false;
  const hidden = nameKeys(drawing.unlettered);
  return !published.printed.some((printed) => hidden.has(nameKey(printed)));
}
