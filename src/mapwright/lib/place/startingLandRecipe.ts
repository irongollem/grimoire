/*
 * The land recipe a place starts from, before the DM touches a slider (#1456). Climate arrives already inherited
 * from the places above.
 */
import { tierOf } from "@/lib/locations/tiers";
import { hash32, stage } from "@/mapwright/lib/hash";
import { DEFAULT_CULTURE, DEFAULT_DECLINE, DEFAULT_MOOD } from "@/mapwright/public/ink";
import {
  DEFAULT_BROKEN,
  DEFAULT_GROWTH,
  DEFAULT_REALMS,
  DEFAULT_RUGGED,
  DEFAULT_SETTLED,
  DEFAULT_WET,
  DEFAULT_WOODED,
  NEW_LAND_CONTESTED,
  DEFAULT_LAND_CLIMATE,
  DEFAULT_LANDMASS,
  DEFAULT_ZONING,
  LAND_CLIMATES,
  type LandClimate,
} from "@/mapwright/public/land";
import { DEFAULT_HAND } from "@/mapwright/public/ink";
import { DEFAULT_PAINT, type LandMapRecipe } from "@/mapwright/public/placeRecipe";
import type { Climate } from "@/types/calendar.types";
import type { LocationType } from "@/types/location.types";

const PLACE_SEED = stage("place.seed");

const CLIMATE_OF: Record<Climate, LandClimate> = {
  polar: LAND_CLIMATES.coldNorth,
  cold: LAND_CLIMATES.coldNorth,
  temperate: DEFAULT_LAND_CLIMATE,
  warm: LAND_CLIMATES.hotSouth,
  tropical: LAND_CLIMATES.hotSouth,
  arid: LAND_CLIMATES.hotSouth,
  underground: DEFAULT_LAND_CLIMATE,
};

export function startingLandRecipe(place: { id: string; locationType: LocationType; climate: Climate | null }): LandMapRecipe {
  const { id, locationType, climate } = place;
  // A world holds every climate, whatever the campaign's weather is.
  const chosen =
    tierOf(locationType) === "cosmic" ? LAND_CLIMATES.wholeWorld : climate ? CLIMATE_OF[climate] : DEFAULT_LAND_CLIMATE;
  return {
    maker: "land",
    hand: DEFAULT_HAND,
    paint: DEFAULT_PAINT,
    mood: { ...DEFAULT_MOOD },
    culture: DEFAULT_CULTURE,
    zoning: DEFAULT_ZONING,
    decline: DEFAULT_DECLINE,
    land: {
      seed: hash32(stage(id), PLACE_SEED, 0, 0),
      strokes: [],
      pins: [],
      landmass: DEFAULT_LANDMASS,
      broken: DEFAULT_BROKEN,
      climate: { ...chosen },
      growth: DEFAULT_GROWTH,
      settled: DEFAULT_SETTLED,
      rugged: DEFAULT_RUGGED,
      wet: DEFAULT_WET,
      wooded: DEFAULT_WOODED,
      realms: DEFAULT_REALMS,
      contested: NEW_LAND_CONTESTED,
      holds: [],
      edits: [],
    },
  };
}
