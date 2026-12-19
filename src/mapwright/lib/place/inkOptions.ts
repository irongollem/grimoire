/*
 * How a recipe is asked to be drawn, for the roll screens and for a window's picture alike.
 */
import type { MapUnits, Decline, DeclineCause } from "@/mapwright/public/ink";
import type { LandMapRecipe } from "@/mapwright/public/landRecipe";
import type { PlaceRecipe } from "@/mapwright/public/placeRecipe";

export interface TownLettering {
  units: MapUnits;
  /** The place's name, on the title plate; never stored in the recipe. */
  name: string;
  /** A year looked at overrides the recipe's own decline. */
  past?: { decline: Decline; cause?: DeclineCause } | null;
}

export function townOptions(of: PlaceRecipe, { units, name, past }: TownLettering) {
  const cause = past ? past.cause : of.declineCause;
  return {
    hand: of.hand,
    paint: of.paint,
    mood: of.mood,
    culture: of.culture,
    decline: past?.decline ?? of.decline,
    ...(cause && { cause }),
    units,
    labels: true,
    furniture: true,
    pins: [],
    title: { name },
  };
}

/** A null name letters the one the generator gave the land. */
export function landOptions(of: LandMapRecipe, { units, name }: { units: MapUnits; name: string | null }) {
  return {
    hand: of.hand,
    paint: of.paint,
    mood: of.mood,
    culture: of.culture,
    zoning: of.zoning,
    units,
    labels: true,
    furniture: true,
    pins: [],
    title: name === null ? {} : { name },
  };
}
