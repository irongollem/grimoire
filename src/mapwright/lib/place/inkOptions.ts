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
  /** What a window says under its name. */
  sentence?: string;
  /** A year looked at overrides the recipe's own decline. */
  past?: { decline: Decline; cause?: DeclineCause } | null;
}

export function townOptions(of: PlaceRecipe, { units, name, sentence, past }: TownLettering) {
  const cause = past ? past.cause : of.declineCause;
  // A painted harm is today's. A year looked at shows it only once the decline has begun by then.
  const scars = past?.decline === "none" ? undefined : of.scars;
  return {
    hand: of.hand,
    paint: of.paint,
    mood: of.mood,
    culture: of.culture,
    decline: past?.decline ?? of.decline,
    ...(cause && { cause }),
    ...(scars && { scars }),
    units,
    labels: true,
    furniture: true,
    pins: [],
    title: { name, sentence },
  };
}

/** A null name letters the one the generator gave the land. */
export function landOptions(of: LandMapRecipe, { units, name, sentence }: { units: MapUnits; name: string | null; sentence?: string }) {
  return {
    hand: of.hand,
    paint: of.paint,
    mood: of.mood,
    culture: of.culture,
    zoning: of.zoning,
    decline: of.decline,
    ...(of.declineCause && { cause: of.declineCause }),
    units,
    labels: true,
    furniture: true,
    pins: [],
    title: name === null ? {} : { name, sentence },
  };
}
